#!/usr/bin/env python3
"""Focused ordinary archive source and tiny disposable Git canaries only."""
import copy,json,os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
import archive_git_context as a,contract,ordinary_context as ordinary

class ArchiveSource(unittest.TestCase):
    @classmethod
    def setUpClass(cls):cls.p=contract.load();cls.plan=a.source_plan(cls.p)
    def test_exact_seven_old_objects_and_source_only(self):
        rows=self.plan['operations'];self.assertEqual(tuple(r['id'] for r in rows),a.IDS)
        self.assertEqual(self.plan['previous']['0.1.7'],{'object':a.OLD17,'kind':'commit','tree':a.OLD17_TREE,'nativeTree':a.OLD17_NATIVE})
        self.assertEqual(self.plan['previous']['0.1.9'],{'object':a.OLD19_TREE,'kind':'tree','ancestorCommit':a.OLD19_ANCESTOR,'nativeTree':a.OLD19_NATIVE})
        self.assertTrue(all(r['envSet']=={'CANDIDATE_SHA':a.ARCHIVE} and r['coreVersion']=='2026.12.3' and r['sourceOrigin']=='archive' and not r['artifactDelivery'] for r in rows));self.assertTrue(self.plan['localPackageOnly']);self.assertFalse(self.plan['normalGateAuthorized'])
        self.assertEqual(rows[1]['argv'][-2:],('--output-dir','native-package'));self.assertEqual(rows[3]['envUnset'],('PYTHONPATH',));self.assertIn('--candidate-only',rows[-1]['argv'])
        with patch.object(ordinary,'_verify_context') as verify:
            for i in a.IDS:
                with self.assertRaises(ValueError):ordinary.bind(self.p,i,'/not-a-qualified-context')
            verify.assert_not_called()
    def test_wrong_archive_parent_environment_denied(self):
        m=contract.load_ordinary(self.p)
        for row in m['sourcePrerequisites'][-2:]:
            for change in ({'stepEnv':{}},{'stepEnv':{'CANDIDATE_SHA':'a'*40}},{'coreVersion':'2026.12.2'}):
                with self.assertRaises(ValueError):ordinary._describe({**row,**change},m['supportPins'])
    def test_local_shallow_actual_context_stops(self):
        # Real protected preview is not a qualified official full checkout.
        with self.assertRaises((ValueError,OSError)):a.qualify_repository(self.p,'a'*40)
        with patch.object(a,'qualify_repository',side_effect=ValueError('HOLD')) as q,patch.object(a,'_linked_metadata') as linked:
            with self.assertRaises(ValueError):a.bind_group(self.p,'a'*40,'/not-a-worktree')
            q.assert_called_once();linked.assert_not_called()
    def test_promisor_or_alternate_rejected_before_any_object_traversal(self):
        from types import SimpleNamespace
        from unittest.mock import patch
        with tempfile.TemporaryDirectory(prefix='ps-inert-preflight-') as name:
            root=Path(name).resolve();common=root/'.git';objects=common/'objects';(objects/'info').mkdir(parents=True);(objects/'pack').mkdir();(common/'config').write_text('[core]\nrepositoryformatversion = 0\n')
            def run(_root,*args,allow_failure=False):
                if args==('rev-parse','--show-toplevel'):value=str(root)+'\n'
                elif args==('rev-parse','--is-shallow-repository'):value='false\n'
                elif args==('rev-parse','--path-format=absolute','--git-common-dir'):value=str(common)+'\n'
                elif _root==Path('/') and args[:6]==('config','--file',str(common/'config'),'--no-includes','--name-only','--get-regexp') and len(args)==7 and allow_failure:return SimpleNamespace(returncode=0 if promisor else 1,stdout=b'remote.origin.promisor\n' if promisor else b'')
                else:self.fail('Unexpected object traversal before rejection: '+str(args))
                return SimpleNamespace(returncode=0,stdout=value.encode())
            for kind in ('promisor-config','alternate-file','http-alternate','promisor-pack'):
                promisor=kind=='promisor-config';file={'alternate-file':objects/'info/alternates','http-alternate':objects/'info/http-alternates','promisor-pack':objects/'pack/inert.promisor'}.get(kind)
                if file:file.write_bytes(b'inert')
                with patch.object(a,'ROOT',root),patch.object(a,'_git',side_effect=run),patch.object(a.custody,'bound_repo') as old,patch.object(a.contract,'verify_source') as source,patch.object(a.custody,'commit_tree') as traverse:
                    with self.assertRaises(ValueError):a.qualify_repository(self.p,'a'*40)
                    old.assert_not_called();source.assert_not_called();traverse.assert_not_called()
                if file:file.unlink()

    def test_tiny_real_detached_link_pointer_index_and_tree(self):
        # Synthetic one-blob repo only, no original archive, no network/ZIP.
        with tempfile.TemporaryDirectory(prefix='ps-inert-linked-git-') as name:
            root=Path(name).resolve();repo=root/'repo';repo.mkdir();a._git(repo,'init','-q');(repo/'one.txt').write_bytes(b'one');a._git(repo,'add','one.txt')
            a._git(repo,'-c','user.name=Inert','-c','user.email=inert@example.invalid','commit','-qm','inert')
            commit=a._line(repo,'rev-parse','HEAD');tree=a._line(repo,'rev-parse','HEAD^{tree}');oid=a._line(repo,'rev-parse','HEAD:one.txt');common=Path(a._line(repo,'rev-parse','--path-format=absolute','--git-common-dir'));w=root/'workspace'
            a._git(repo,'worktree','add','--detach',str(w),commit);(w/'.git').chmod(0o444)
            rows={'one.txt':('100644',oid,3)};link=a._linked_metadata(w,common,commit,tree,rows);self.assertEqual(link['head'],commit)
            with self.assertRaises(ValueError):a._linked_metadata(w,common,'a'*40,tree,rows)
            with self.assertRaises(ValueError):a._linked_metadata(w,common,commit,tree,{**rows,'extra.txt':('100644',oid,3)})
            with self.assertRaises(ValueError):a._linked_metadata(w,root,commit,tree,rows)
            a._git(repo,'worktree','remove','--force',str(w));self.assertFalse(w.exists())
    def test_tiny_raw_source_and_untrusted_local_pair_continuity(self):
        with tempfile.TemporaryDirectory(prefix='ps-inert-local-package-') as name:
            w=Path(name).resolve();(w/'.git').write_text('inert metadata');(w/'.git').chmod(0o444);f=w/'one';f.write_bytes(b'one');f.chmod(0o444);out=w/a.OUTPUT;out.mkdir(mode=0o700);w.chmod(0o555)
            rows={'one':('100644',a.custody.object_sha(b'one'),3)}
            try:
                self.assertEqual(a._raw_source(w,rows),a.custody.inventory_sha(rows));self.assertEqual(a.package_state(w,self.plan,'empty'),{'phase':'empty','localOnly':True})
                data=b'not a real ZIP; source continuity ONLY';z=out/a.ZIP;z.write_bytes(data);z.chmod(0o600);r=out/a.RECEIPT
                receipt={'schema':'pilotsuite/native-candidate-receipt/1','commit':self.plan['archiveCommit'],'repository_tree':self.plan['archiveTree'],'app_tree':self.plan['appTree'],'native_tree':self.plan['nativeTree'],'app_version':self.plan['appVersion'],'integration_version':self.plan['nativeVersion'],'asset':a.ZIP,'sha256':a.sha(data),'bytes':len(data),'deployment_authorized':False}
                r.write_text(json.dumps(receipt));r.chmod(0o600);pair=a.package_state(w,self.plan,'pair');self.assertTrue(pair['contentVerificationStillRequired']);self.assertTrue(pair['localOnly'])
                with self.assertRaises(ValueError):a.package_state(w,self.plan,'empty')
                z.write_bytes(b'changed');self.assertNotEqual(a.sha(z.read_bytes()),pair['zipSHA256'])
                with self.assertRaises(ValueError):a.package_state(w,self.plan,'pair')
                z.write_bytes(data);(out/'extra').write_text('other')
                with self.assertRaises(ValueError):a.package_state(w,self.plan,'pair')
                (out/'extra').unlink();f.chmod(0o644);f.write_bytes(b'bad');f.chmod(0o444)
                with self.assertRaises(ValueError):a._raw_source(w,rows)
            finally:w.chmod(0o700);f.chmod(0o600);(w/'.git').chmod(0o600)
    def test_group_before_after_immutable_and_pair_bytes_not_replaced(self):
        before={'candidateCommit':'a'*40,'candidateTree':'b'*40,'archiveCommit':a.ARCHIVE,'archiveTree':a.TREE,'sourceInventorySHA256':'a'*64,'link':{'worktree':'/inert'},'package':{'phase':'empty','localOnly':True},'normalGateAuthorized':False,'artifactDelivery':False};bound={'plan':self.plan,'before':before,'normalGateAuthorized':False}
        pair={'phase':'pair','zipSHA256':'a'*64,'localOnly':True,'contentVerificationStillRequired':True};after={**before,'package':pair}
        with patch.object(a,'verify_context',return_value=after):self.assertEqual(a.recheck_group(self.p,bound,'pair',pair),after)
        with patch.object(a,'verify_context',return_value={**after,'sourceInventorySHA256':'b'*64}):
            with self.assertRaises(ValueError):a.recheck_group(self.p,bound,'pair',pair)
        with patch.object(a,'verify_context',return_value={**after,'package':{**pair,'zipSHA256':'b'*64}}):
            with self.assertRaises(ValueError):a.recheck_group(self.p,bound,'pair',pair)

if __name__=='__main__':unittest.main()
