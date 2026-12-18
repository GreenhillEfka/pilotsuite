import json
import unittest
from dataclasses import replace
from pilotsuite.core.native_authoring import Definition, NativeDraftBlocked, basis
from pilotsuite.core.native_automation_edits import _prepare, structured_preview

DOC=b'{"id":"a","mode":"queued","trigger":[{"platform":"state","entity_id":"binary_sensor.motion","to":"on"}],"condition":[{"condition":"state","entity_id":"input_boolean.auto","state":"on"}],"action":[{"service":"light.turn_on","target":{"entity_id":"light.zone"},"data":{"brightness_pct":35,"transition":2}},{"service":"notify.private","data":{"message":"private-value"}}]}'
S=Definition('ha','automation','automation.test','registry','a','a','native_editor',True,DOC)
K=b'fixture-key'*4
Z={S.entity_id,'binary_sensor.motion','input_boolean.auto','light.zone'}


def change(section,field,value,index=0):
    return {'section':section,'index':index,'field':field,'value':value}


class Tests(unittest.TestCase):
    def go(self,edits, source=S, zone=Z):
        return structured_preview(source,K,basis(S,K),zone,edits)

    def test_edit_all_blocks_without_touching_source(self):
        edits=[change('triggers','for_seconds',120),change('conditions','state','off'),change('actions','brightness_pct',45)]
        r, prepared = _prepare(S,K,basis(S,K),Z,edits)
        self.assertEqual([x['operation'] for x in r['operations']], ['add','replace','replace'])
        self.assertEqual([x['proposed'] for x in r['operations']], [120,'off',45])
        self.assertFalse(r['apply_supported'])
        self.assertNotIn('private',repr(r))
        self.assertEqual(S.raw,DOC)
        self.assertEqual(r['draft'],self.go(edits[::-1])['draft'])
        self.assertNotEqual(r['draft'],self.go(edits[:-1])['draft'])
        expected=json.loads(DOC)
        expected['trigger'][0]['for']={'seconds':120}
        expected['condition'][0]['state']='off'
        expected['action'][0]['data']['brightness_pct']=45
        self.assertEqual(prepared,expected)

    def test_ambiguity_scope_and_unsupported_actions(self):
        for edits in ([change('actions','brightness_pct',45,1)],[change('actions','brightness_pct',True)],
                      [change('conditions','state','{{ x }}')],[change('triggers','for_seconds',0)],
                      [change('actions','brightness_pct',45)]*2):
            with self.assertRaises(NativeDraftBlocked):
                self.go(edits)
        with self.assertRaisesRegex(NativeDraftBlocked,'out_of_zone'):
            self.go([change('actions','brightness_pct',45)],zone=Z-{'light.zone'})
        with self.assertRaisesRegex(NativeDraftBlocked,'revision_conflict'):
            self.go([change('actions','brightness_pct',45)],source=replace(S,raw=DOC+b' '))
        self.assertEqual(self.go([change('actions','brightness_pct',35)])['operations'],[])

    def test_modern_sections_and_ambiguous_mixture(self):
        doc=json.loads(DOC)
        for key in ('trigger','condition','action'):
            doc[key+'s']=doc.pop(key)
        source=replace(S,raw=json.dumps(doc).encode())
        edits=[change('actions','brightness_pct',75)]
        self.assertEqual(structured_preview(source,K,basis(source,K),Z,edits)['operations'][0]['proposed'],75)
        doc['trigger']=doc['triggers']
        source=replace(S,raw=json.dumps(doc).encode())
        with self.assertRaisesRegex(NativeDraftBlocked,'ambiguous_section'):
            structured_preview(source,K,basis(source,K),Z,[change('triggers','for_seconds',90)])
