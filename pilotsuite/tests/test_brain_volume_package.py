"""Generic R48 package exact inventory, mirrors, custody and range safety."""
import ast
import hashlib
import json
import math
from pathlib import Path
import runpy
import struct
import unittest
from pilotsuite.panel_assets import PANEL_ASSETS, PANEL_DATA_ASSETS, PANEL_DATA_SHA256
ROOT=Path(__file__).resolve().parents[2]
NATIVE=ROOT/'custom_components/pilotsuite_single_action'
APP=ROOT/'pilotsuite/pilotsuite/web/app-panel'
PREFIX='brain-volume-r48-v1-'
VIEWS=['overview', *[f'slot-{i}' for i in range(13)]]
VIEW_NAMES={PREFIX+v+'.'+s for v in VIEWS for s in ('vertices.bin','indices.bin','ranges.json')}
NAMES=VIEW_NAMES|{PREFIX+'manifest.json',PREFIX+'attribution.txt'}

class BrainVolumePackage(unittest.TestCase):
    def test_exact_pins_routes_inventory_and_historical_preservation(self):
        self.assertEqual(NAMES,{n for n in PANEL_DATA_ASSETS if n.startswith(PREFIX)})
        self.assertEqual(NAMES,{n for n in PANEL_DATA_SHA256 if n.startswith(PREFIX)})
        self.assertFalse(NAMES&set(PANEL_ASSETS))
        tree=ast.parse((NATIVE/'native.py').read_text());routes={}
        for call in ast.walk(tree):
            if isinstance(call,ast.Call) and isinstance(call.func,ast.Name) and call.func.id=='StaticPathConfig' and call.args and isinstance(call.args[0],ast.Constant) and isinstance(call.args[0].value,str) and PREFIX in call.args[0].value:
                name=call.args[0].value.removeprefix('/pilotsuite-single-action/');self.assertNotIn(name,routes);routes[name]=call
        self.assertEqual(set(routes),NAMES)
        members=runpy.run_path(str(ROOT/'scripts/native_package_members.py'))
        self.assertTrue(NAMES<=members['REQUIRED']);self.assertEqual({n for n in members['BINARY_ASSETS'] if n.startswith(PREFIX)},{n for n in VIEW_NAMES if n.endswith('.bin')})
        self.assertEqual(members['REVIEWED_DATA_SHA256'],PANEL_DATA_SHA256)
        self.assertFalse(NAMES&set(members['HISTORICAL_REVIEWED_DATA_SHA256']))
        for name in NAMES:
            self.assertEqual(PANEL_DATA_ASSETS[name],name);raw=(NATIVE/name).read_bytes();self.assertEqual((APP/name).read_bytes(),raw);self.assertEqual(hashlib.sha256(raw).hexdigest(),PANEL_DATA_SHA256[name]);self.assertEqual(members['member_name'](members['PREFIX']+name),name)
            route=routes[name];self.assertEqual(route.args[0].value,'/pilotsuite-single-action/'+name);self.assertEqual(route.args[1].args[0].args[0].value,name);self.assertIs(route.args[2].value,False)
        for bad in (PREFIX+'slot-13.vertices.bin',PREFIX+'slot-00.indices.bin',PREFIX+'other.json','private/'+PREFIX+'overview.vertices.bin','../'+PREFIX+'overview.vertices.bin'):
            self.assertNotIn(bad,PANEL_DATA_ASSETS)
            with self.assertRaises(ValueError):members['member_name'](members['PREFIX']+bad)
        records=members['collect_worktree'](ROOT)
        for bad in (PREFIX+'overview.vertices.bin',PREFIX+'slot-7.ranges.json'):
            with self.assertRaisesRegex(ValueError,'unreviewed data asset bytes'):
                members['validate_records']({**records,bad:records[bad]+b'\0'})
            with self.assertRaisesRegex(ValueError,'missing native package members'):
                members['validate_records']({n:v for n,v in records.items() if n!=bad})

    def test_manifest_views_and_exact_bounded_data(self):
        data=json.loads((NATIVE/(PREFIX+'manifest.json')).read_bytes());self.assertEqual(data['geometryRevision'],PREFIX[:-1]);self.assertEqual(data['activeSlotMask'],'0x1fff');self.assertEqual(set(data['views']),set(VIEWS));self.assertEqual(data['resolution'],48)
        self.assertEqual(data['exactExteriorVolume'],['2222066172076840299861457972168837','54896281108100604255881377656'])
        seen=set();triangles=0
        for view,row in data['views'].items():
            self.assertEqual(set(row),{'vertices','triangles','files'});files=row['files'];self.assertEqual(set(files),{PREFIX+view+'.'+s for s in ('vertices.bin','indices.bin','ranges.json')});seen.update(files)
            for name,pin in files.items():
                raw=(NATIVE/name).read_bytes();self.assertEqual(pin,{'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw)});self.assertEqual(pin['sha256'],PANEL_DATA_SHA256[name])
            verts=list(struct.iter_unpack('<6f',(NATIVE/(PREFIX+view+'.vertices.bin')).read_bytes()));idx=[x[0] for x in struct.iter_unpack('<H',(NATIVE/(PREFIX+view+'.indices.bin')).read_bytes())];ranges=json.loads((NATIVE/(PREFIX+view+'.ranges.json')).read_bytes());self.assertEqual(len(verts),row['vertices']);self.assertEqual(len(idx),row['triangles']*3);self.assertLess(len(verts),65535);self.assertEqual(set(idx),set(range(len(verts))));self.assertTrue(all(math.isfinite(x) and abs(x)<=2 for v in verts for x in v));self.assertTrue(all(abs(sum(x*x for x in v[3:])-1)<1e-5 for v in verts));self.assertTrue(all(len(set(idx[i:i+3]))==3 for i in range(0,len(idx),3)))
            end=0;slots=[];others=set()
            for r in ranges:
                self.assertEqual(set(r),{'slot','kind','other','start','count'});self.assertEqual(r['start'],end);self.assertGreater(r['count'],0);self.assertEqual(r['count']%3,0);end+=r['count'];slots.append(r['slot']);
                if view=='overview':self.assertEqual((r['kind'],r['other']),('exterior',None))
                elif r['kind']=='interface':self.assertIn(r['other'],range(13));self.assertNotEqual(r['other'],r['slot']);self.assertNotIn(r['other'],others);others.add(r['other'])
                else:self.assertEqual((r['kind'],r['other']),('exterior',None))
            self.assertEqual(end,len(idx));self.assertEqual(slots,list(range(13)) if view=='overview' else [int(view[5:])]*len(slots));triangles+=row['triangles']
        self.assertEqual(seen,VIEW_NAMES);self.assertEqual(triangles,68310+177350)
        attribution=(NATIVE/(PREFIX+'attribution.txt')).read_text();self.assertIn('CC BY 4.0',attribution);self.assertIn('10.48539/HBM929.XKCL.339',attribution);self.assertIn('No zone names, entity identifiers, account data or home configuration',attribution)
