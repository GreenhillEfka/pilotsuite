"""Orchestration-unit checks only, not native Core or App test results."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import os
import xml.etree.ElementTree as ET
import run_native_group_lab as lab

def collection(ids):
    return "\n".join(sorted(ids))+"\n24 tests collected in 0.1s\n"

def junit(ids,skips=(),bad_module=False):
    root=ET.Element("testsuites")
    suite=ET.SubElement(root,"testsuite",tests=str(len(ids)),failures="0",errors="0",skipped=str(len(skips)))
    for i,n in enumerate(ids):
        path,name=n.split("::",1)
        cls=path[:-3].replace("/",".")
        if bad_module and i==0:cls="wrong.module"
        child=ET.SubElement(suite,"testcase",classname=cls,name=name)
        if i in skips:ET.SubElement(child,"skipped")
    return ET.tostring(root)

class Gate(unittest.TestCase):
    def test_exact_native_ids(self):
        self.assertEqual(len(lab.EXPECTED),24)
        self.assertEqual(lab.validate_collection(collection(lab.EXPECTED)),sorted(lab.EXPECTED))
        self.assertEqual(lab.validate_junit(junit(sorted(lab.EXPECTED))),sorted(lab.EXPECTED))

    def test_collection_counts_are_not_enough(self):
        ids=sorted(lab.EXPECTED)
        for bad in (ids[:-1],ids[:-1]+[ids[0]],ids[:-1]+["tests/components/group/wrong.py::test_other"]):
            with self.assertRaises(lab.Blocked):lab.validate_collection(collection(bad))
        with self.assertRaises(lab.Blocked):lab.validate_collection(collection(ids).replace("24 tests collected","25 tests collected"))

    def test_junit_skip_and_module_identity(self):
        ids=sorted(lab.EXPECTED)
        for bad in (junit(ids,[1]),junit(ids,bad_module=True),junit(ids[:-1]),junit(ids[:-1]+[ids[0]])):
            with self.assertRaises(lab.Blocked):lab.validate_junit(bad)

    def test_junit_aggregate_and_case_failure(self):
        root=ET.fromstring(junit(sorted(lab.EXPECTED)));suite=root.find("testsuite")
        suite.set("errors","1")
        with self.assertRaises(lab.Blocked):lab.validate_junit(ET.tostring(root))
        suite.set("errors","0");ET.SubElement(suite.find("testcase"),"failure")
        with self.assertRaises(lab.Blocked):lab.validate_junit(ET.tostring(root))

    def test_terminal_summary_rejects_non_strict_xpass_and_deselection(self):
        self.assertIn("24 passed",lab.validate_run_summary("collected\n24 passed, 1 warning in 1.0s"))
        for bad in ("24 passed, 1 xpassed in 1.0s","24 passed, 1 deselected in 1.0s",
                    "23 passed in 1.0s","24 passed, 1 skipped in 1.0s"):
            with self.assertRaises(lab.Blocked):lab.validate_run_summary(bad)

    def test_hash_mismatch_fails_before_checkout(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"wrong.py";p.write_text("not approved")
            with self.assertRaisesRegex(lab.Blocked,"hash mismatch"):
                lab.read_package(p,Path(d))

    def test_wrong_pinned_commit_no_source_access(self):
        with patch.object(lab,"git",side_effect=AssertionError("must not access")):
            with self.assertRaisesRegex(lab.Blocked,"verified manifest"):
                lab.source_guard(Path("/not-a-real-core"),"1"*40,{})

    def test_without_verified_commit_no_source_access(self):
        with patch.object(lab,"git",side_effect=AssertionError("must not access")):
            with self.assertRaisesRegex(lab.Blocked,"Supply exact"):
                lab.source_guard(Path("/not-a-real-core"),"",{})

    def test_probe_environment_removes_credentials_and_configuration(self):
        with tempfile.TemporaryDirectory() as d:
            with patch.dict(os.environ,{"SUPERVISOR_TOKEN":"synthetic-not-a-credential","PYTEST_ADDOPTS":"-k nothing","HASS_TOKEN":"synthetic","PYTHONPATH":"unwanted"}):
                result=lab.clean_env(Path(d))
                self.assertNotIn("SUPERVISOR_TOKEN",result)
                self.assertNotIn("HASS_TOKEN",result)
                self.assertNotIn("PYTEST_ADDOPTS",result)
                self.assertNotIn("PYTHONPATH",result)
                self.assertEqual(result["PYTHONDONTWRITEBYTECODE"],"1")
                self.assertEqual(Path(result["HOME"]).parent,Path(d))
                self.assertEqual(Path(result["XDG_CONFIG_HOME"]).parent,Path(d))

    def test_exact_bootstrap_and_no_unqualified_entrypoints(self):
        core=Path("/disposable/core")
        bootstrap=str(core/lab.M["bootstrap_entrypoint"]["file"])
        good={"python":[3,14,2],"venv":True,"versions":lab.M["pinned_distributions"],
              "modules":{"homeassistant":str(core/"homeassistant/__init__.py")},"bootstrap":bootstrap,
              "pytest11":[{"distribution":"pytest-homeassistant","name":"pytest_homeassistant","value":"pytest_homeassistant.bootstrap"}]}
        self.assertEqual(lab.validate_interpreter_data(good,core),good)
        for bad in (
          dict(good,bootstrap="/unrelated/pytest_homeassistant/bootstrap.py"),
          dict(good,versions=dict(good["versions"],pytest="0.0")),
          dict(good,pytest11=good["pytest11"]+[{"distribution":"unknown","name":"extra","value":"extra"}]),
          dict(good,pytest11=good["pytest11"]+[{"distribution":"anyio","name":"anyio","value":"other"}]),
          dict(good,pytest11=[]),
        ):
            with self.assertRaises(lab.Blocked):lab.validate_interpreter_data(bad,core)
        self.assertTrue(lab.validate_bootstrap_trace("PLUGIN registered: <module 'pytest_homeassistant.bootstrap' from '"+bootstrap+"'>",core))
        with self.assertRaises(lab.Blocked):lab.validate_bootstrap_trace("no original bootstrap",core)

    def test_actual_critical_source_bytes_must_match_head(self):
        names=[lab.M["bootstrap_entrypoint"]["file"],"pyproject.toml","homeassistant/components/group/config_flow.py"]
        with tempfile.TemporaryDirectory() as d:
            root=Path(d).resolve()
            for f in names:
                p=root/f;p.parent.mkdir(parents=True,exist_ok=True);p.write_text("official-bytes")
            def git(c,*args):
                if args[:2]==("ls-tree","-r"):return ("\0".join(names)+"\0").encode()
                if args[:1]==("show",):return b"official-bytes"
                raise AssertionError(args)
            with patch.object(lab,"git",side_effect=git):
                self.assertEqual(lab.critical_sources(root),3)
                (root/names[2]).write_text("wrong")
                with self.assertRaisesRegex(lab.Blocked,"Critical Core source differs"):
                    lab.critical_sources(root)

    def test_existing_unapproved_test_file_is_not_overwritten(self):
        # Small mocked identity-only checkout, never invoking Git or Core.
        with tempfile.TemporaryDirectory() as d:
            root=Path(d).resolve()
            target=root/lab.CASE_DIR;target.mkdir(parents=True)
            (root/"pyproject.toml").write_text("exact")
            name=lab.FILES[0]["file"];p=target/name;p.write_text("different")
            commit=lab.M["verified_upstream_commit"]
            def git_text(c,*args):
                if args==("rev-parse","--show-toplevel"):return str(root)
                if args[:1]==("rev-parse",):return commit
                if args==("remote","get-url","origin"):return "https://github.com/home-assistant/core"
                raise AssertionError(args)
            def git(c,*args):
                if args==("ls-files","-v","-z"):return b"H pyproject.toml\0"
                if args==("ls-files","--others","--ignored","--exclude-standard","-z"):return b""
                if args==("show","HEAD:pyproject.toml"):return b"exact"
                if args[:2]==("status","--porcelain=v1"):return f"?? {lab.CASE_DIR}/{name}\0".encode()
                raise AssertionError(args)
            with patch.object(lab,"git_text",side_effect=git_text),patch.object(lab,"git",side_effect=git),patch.object(lab,"critical_sources",return_value=1):
                with self.assertRaisesRegex(lab.Blocked,"Existing fixture differs"):
                    lab.source_guard(root,commit,{name:b"approved"})
            self.assertEqual(p.read_text(),"different")
            def skip_index(c,*args):
                if args==("ls-files","-v","-z"):return b"S pyproject.toml\0"
                return git(c,*args)
            with patch.object(lab,"git_text",side_effect=git_text),patch.object(lab,"git",side_effect=skip_index):
                with self.assertRaisesRegex(lab.Blocked,"nonstandard"):
                    lab.source_guard(root,commit,{name:b"approved"})
            def ignored(c,*args):
                if args==("ls-files","--others","--ignored","--exclude-standard","-z"):return b"pytest.ini\0"
                return git(c,*args)
            with patch.object(lab,"git_text",side_effect=git_text),patch.object(lab,"git",side_effect=ignored):
                with self.assertRaisesRegex(lab.Blocked,"ignored local"):
                    lab.source_guard(root,commit,{name:b"approved"})

if __name__=="__main__":unittest.main()
