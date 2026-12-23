"""Drift and checkout identity checks using only temporary synthetic sources."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[2]


class WikiCheck(unittest.TestCase):
    def test_exact_check_never_mutates_and_generation_still_works(self):
        with tempfile.TemporaryDirectory(prefix="ps-wiki-check-") as directory:
            root=Path(directory)
            script=root/"scripts"/"sync_native_wiki.py"
            script.parent.mkdir()
            shutil.copyfile(ROOT/"scripts"/"sync_native_wiki.py",script)
            app=root/"pilotsuite"/"pilotsuite"
            (app/"web").mkdir(parents=True)
            (app/"workspace_api.py").write_text('PROJECT_WIKI_TARGET = "fixture"\n',encoding="utf-8")
            (app/"web"/"project-wiki.html").write_text("<p>Test Wiki ä</p>\n",encoding="utf-8")
            (root/"CHANGELOG.md").write_text("Fixture change\n",encoding="utf-8")
            output=root/"custom_components"/"pilotsuite_single_action"/"project_wiki.json"
            output.parent.mkdir(parents=True)
            # The reader is now a canonical JS/CSS projection into both
            # already loaded surfaces. The synthetic Wiki fixture must carry
            # those exact dependencies as well as the bundled document.
            for relative in (
                "scripts/wiki_release_reader_shared.js",
                "scripts/wiki_release_reader_shared.css",
                "custom_components/pilotsuite_single_action/native_wiki.js",
                "pilotsuite/pilotsuite/web/appearance.js",
                "pilotsuite/pilotsuite/web/styles.css",
            ):
                shutil.copyfile(ROOT/relative,root/relative)
            projection=output.parent/"native_wiki.js"
            projection_bytes=projection.read_bytes()
            def run(*args):
                return subprocess.run([sys.executable,str(script),*args],cwd=root,capture_output=True)
            self.assertNotEqual(run("--check").returncode,0)
            self.assertFalse(output.exists())
            self.assertEqual(list(output.parent.iterdir()),[projection])
            self.assertEqual(run().returncode,0)
            exact=output.read_bytes();mtime=output.stat().st_mtime_ns
            self.assertEqual(run("--check").returncode,0)
            self.assertEqual(output.stat().st_mtime_ns,mtime)
            # Byte-level drift including line ending discrepancy is not fixed.
            output.write_bytes(exact.replace(b"\n",b"\r\n"))
            stale=output.read_bytes();mtime=output.stat().st_mtime_ns
            failure=run("--check")
            self.assertNotEqual(failure.returncode,0)
            self.assertIn(b"stale",failure.stderr)
            self.assertEqual(output.read_bytes(),stale)
            self.assertEqual(output.stat().st_mtime_ns,mtime)
            self.assertEqual(set(output.parent.iterdir()),{output,projection})
            self.assertEqual(run().returncode,0)
            self.assertEqual(output.read_bytes(),exact)
            backups=list(output.parent.glob("*.bak"))
            self.assertEqual(len(backups),1)
            self.assertEqual(backups[0].read_bytes(),stale)
            canonical=root/"scripts"/"wiki_release_reader_shared.js"
            original=canonical.read_bytes()
            canonical.write_bytes(original+b"\n// fixture drift\n")
            self.assertNotEqual(run("--check").returncode,0)
            self.assertIn(b"projection differs",run("--check").stderr)
            self.assertEqual(projection.read_bytes(),projection_bytes)
            self.assertEqual(output.read_bytes(),exact)
            canonical.write_bytes(original)
            self.assertEqual(run("--check").returncode,0)
            (root/"CHANGELOG.md").write_text("Changed fixture\n",encoding="utf-8")
            self.assertNotEqual(run("--check").returncode,0)
            self.assertEqual(output.read_bytes(),exact)


class CandidateCheck(unittest.TestCase):
    def test_wrong_commit_even_same_tree_and_dirty_bytes_fail(self):
        with tempfile.TemporaryDirectory(prefix="ps-candidate-check-") as directory:
            root=Path(directory)
            env=dict(os.environ,GIT_CONFIG_NOSYSTEM="1",GIT_CONFIG_GLOBAL=os.devnull)
            def git(*args):
                return subprocess.check_output(["git","-C",str(root),*args],env=env,stderr=subprocess.PIPE,text=True).strip()
            def check(ref):
                return subprocess.run(["bash",str(ROOT/"scripts"/"check_ci_candidate.sh"),ref],
                                      cwd=root,env=env,capture_output=True)
            git("init","-q")
            git("config","user.name","Fixture")
            git("config","user.email","fixture@example.invalid")
            tracked=root/"tracked.txt";tracked.write_text("unchanged",encoding="utf-8")
            git("add",tracked.name);git("commit","-qm","first");first=git("rev-parse","HEAD")
            git("commit","--allow-empty","-qm","same tree");second=git("rev-parse","HEAD")
            self.assertEqual(git("rev-parse",first+"^{tree}"),git("rev-parse",second+"^{tree}"))
            self.assertEqual(check(second).returncode,0)
            self.assertNotEqual(check(first).returncode,0)
            self.assertNotEqual(check("HEAD").returncode,0)
            tracked.write_text("modified",encoding="utf-8")
            self.assertNotEqual(check(second).returncode,0)
            tracked.write_text("unchanged",encoding="utf-8")
            self.assertEqual(check(second).returncode,0)
