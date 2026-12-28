#!/usr/bin/env python3
"""Inert tests only; neither HA nor an installer is invoked."""
import copy
from email.message import Message
import unittest
import qualify_lab as q

class Dist:
    def __init__(self, name, version, requirements=None, python=None, extra=None):
        self.metadata = Message()
        self.metadata['Name'] = name
        self.metadata['Version'] = version
        self.version = version
        self.requires = requirements
        if python: self.metadata['Requires-Python'] = python
        if extra: self.metadata['Provides-Extra'] = extra

class ExactMetadata(unittest.TestCase):
    def setUp(self):
        self.dists = {k:[Dist(k,v)] for k,v in q.REQUIRED.items()}
        self.dists['aiohue'] = [Dist('aiohue','4.9.3',sorted(q.HUE_RUNTIME|q.HUE_TEST),'>=3.11','test')]
        self.dists['asyncio-throttle'] = [Dist('asyncio_throttle','1.0.2',None,'>=3.6')]
        self.manifests = {k:{'domain':k,'requirements':list(v)} for k,v in q.MANIFESTS.items()}
    def inspect(self):
        return q.missing_only(lambda n:self.dists.get(n,[]),lambda _,d:self.manifests[d])
    def denied(self):
        with self.assertRaises(q.Hold): self.inspect()
    def test_exact_or_missing_only_two_reviewed_hashes(self):
        self.assertEqual(self.inspect(),[])
        for names in (['aiohue'],['asyncio-throttle'],list(q.HUE_WHEELS)):
            with self.subTest(names=names):
                old=copy.deepcopy(self.dists)
                for name in names: self.dists.pop(name)
                self.assertEqual(self.inspect(), [f'{n}=={v} --hash=sha256:{h}' for n,(v,h) in q.HUE_WHEELS.items() if n in names])
                self.dists=old
    def test_required_absent_wrong_or_duplicate_never_install(self):
        for name,version in q.REQUIRED.items():
            with self.subTest(name=name):
                original=self.dists[name]
                for bad in ([],[Dist(name,'0')],original*2):
                    self.dists[name]=bad; self.denied()
                self.dists[name]=original
    def test_optional_wrong_duplicate_or_ambiguous_never_install(self):
        for name,(version,_) in q.HUE_WHEELS.items():
            with self.subTest(name=name):
                original=self.dists[name]
                for bad in ([Dist(name,'0')],original*2,[Dist('wrong-name',version)]):
                    self.dists[name]=bad; self.denied()
                self.dists[name]=original
    def test_wrong_name_or_two_metadata_versions_deny(self):
        self.dists['aiohttp'][0].metadata['Version']='3.14.5'; self.denied()
    def test_manifest_wrong_extra_duplicate_and_untyped(self):
        for name,original in list(self.manifests.items()):
            for bad in (None, {}, {'domain':'other','requirements':original['requirements']},
                        {**original,'requirements':original['requirements']*2},
                        {**original,'requirements':original['requirements']+['extra==1']},
                        {**original,'requirements':'aiohue==4.9.3'}):
                self.manifests[name]=bad; self.denied()
            self.manifests[name]=original
    def test_hue_runtime_or_unknown_extra_mutation_denied(self):
        x=self.dists['aiohue'][0]; original=x.requires
        for bad in (original+['unknown'],original+['unknown; extra == "test"'],
                    [v for v in original if v!='awesomeversion'],original+['aiohttp'],
                    [v+'; python_version < "3.15"' if v=='aiohttp' else v for v in original]):
            x.requires=bad; self.denied()
        x.requires=original
        x.metadata['Provides-Extra']='other'; self.denied()
    def test_throttle_no_new_dependency(self):
        self.dists['asyncio-throttle'][0].requires=['unknown']; self.denied()
    def test_manifest_duplicate_json_denied(self):
        with self.assertRaises(q.Hold): q.unique_json([('domain','hue'),('domain','hue')])
    def test_missing_cannot_mask_mismatch(self):
        self.dists.pop('aiohue');self.dists['asyncio-throttle']=[Dist('asyncio-throttle','2')];self.denied()

if __name__ == '__main__': unittest.main()
