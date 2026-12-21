from pathlib import Path
from runpy import run_path
from types import SimpleNamespace
import unittest

project=run_path(str(Path(__file__).resolve().parents[2] /
   "custom_components/pilotsuite_single_action/brain_entity_labels.py"))["project_entity_labels"]


class BrainLabelsTest(unittest.TestCase):
    def test_exact_display_names_and_no_scope_expansion(self):
        def row(id,hidden=False):
            return SimpleNamespace(entity_id=id,labels={"work","unknown","bad","same"},disabled=False,hidden_by=hidden)
        rows={key:row(key,key=="light.hidden") for key in ("light.demo","light.hidden","light.denied","light.foreign")}
        labels={"work":("work","Arbeitsbereich"),"same":("same","Arbeitsbereich"),"bad":("bad","Line\nbreak")}
        def get_label(key):
            return SimpleNamespace(label_id=labels[key][0],name=labels[key][1]) if key in labels else None
        found=project(["light.demo","light.hidden","light.denied"],get_entity=rows.get,get_label=get_label,
                      can_read=lambda id:id!="light.denied")
        self.assertEqual(found,{"light.demo":["Arbeitsbereich"]})
