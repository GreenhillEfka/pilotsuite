"""Pure local checks for the Stage 1 result validator; never run HA/Core."""
import hashlib
import unittest
import xml.etree.ElementTree as ET

import run_stage1 as stage


def collection(ids):
    return "\n".join([*sorted(ids), "7 tests collected in 0.1s"])


def junit(ids, *, skipped=False, extra=False, wrong_module=False):
    suites=ET.Element("testsuites")
    suite=ET.SubElement(suites,"testsuite",tests=str(len(ids)+int(extra)),failures="0",errors="0",
                        skipped=str(int(skipped)))
    for i,ident in enumerate(sorted(ids)):
        node=ET.SubElement(suite,"testcase",classname="wrong.module" if wrong_module else
                           "tests.components.group.test_native_group_readonly_projection",
                           name=ident.partition("::")[2])
        if i==0 and skipped:
            ET.SubElement(node,"skipped")
    if extra:
        ET.SubElement(suite,"testcase",classname="other",name="unapproved")
    return ET.tostring(suites)


class StageEvidenceTests(unittest.TestCase):
    def test_collection_exact(self):
        self.assertEqual(stage.validate_stage_collection(collection(stage.EXPECTED)),sorted(stage.EXPECTED))

    def test_collection_wrong_or_duplicate_case_fails(self):
        ids=sorted(stage.EXPECTED)
        for invalid in [ids[:-1],ids[:-1]+[ids[0]],ids+["tests/components/group/test_native_group_readonly_projection.py::test_extra"]]:
            with self.subTest(invalid=invalid):
                with self.assertRaises(ValueError):
                    stage.validate_stage_collection(collection(invalid))

    def test_collection_wrong_total_fails(self):
        with self.assertRaises(ValueError):
            stage.validate_stage_collection(collection(stage.EXPECTED).replace("7 tests collected","8 tests collected"))

    def test_junit_exact(self):
        self.assertEqual(stage.validate_stage_junit(junit(stage.EXPECTED)),sorted(stage.EXPECTED))

    def test_junit_skip_fails(self):
        with self.assertRaises(ValueError):
            stage.validate_stage_junit(junit(stage.EXPECTED,skipped=True))

    def test_junit_extra_fails(self):
        with self.assertRaises(ValueError):
            stage.validate_stage_junit(junit(stage.EXPECTED,extra=True))

    def test_junit_wrong_module_fails(self):
        with self.assertRaises(ValueError):
            stage.validate_stage_junit(junit(stage.EXPECTED,wrong_module=True))

    def test_junit_duplicate_fails(self):
        ids=sorted(stage.EXPECTED)
        with self.assertRaises(ValueError):
            stage.validate_stage_junit(junit(ids[:-1]+[ids[0]]))

    def test_stage_bytes_and_pins(self):
        self.assertEqual(len(stage.EXPECTED),7)
        self.assertEqual(stage.M["app_variants_not_executed"],66)
        for name,data in stage.STAGE.items():
            self.assertEqual(hashlib.sha256(data).hexdigest(),stage.M["files"][name])
        self.assertEqual(len(stage.M["native_translation_paths"]),8)
        self.assertEqual(stage.M["core_tree"],"f8acf2f6ed4339d4d5f0892394c280404efd0252")


if __name__=="__main__":
    unittest.main()
