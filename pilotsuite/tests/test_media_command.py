from datetime import datetime, timezone
from pathlib import Path
from runpy import run_path
from types import SimpleNamespace
import unittest

command=run_path(str(Path(__file__).resolve().parents[2] /
                      'custom_components/pilotsuite_single_action/media_command.py'))['media_command']
FEATURES={'play':16384,'pause':1,'volume':4}
TIME=datetime(2026,12,21,tzinfo=timezone.utc)


def player(mask=16389, state='playing', **attrs):
    return SimpleNamespace(state=state,last_updated=TIME,attributes={'supported_features':mask,**attrs})


class MediaCommandTest(unittest.TestCase):
    def test_exact_native_actions_and_zero_volume(self):
        for kind,name in [('play','media_play'),('pause','media_pause')]:
            self.assertEqual(command(kind,None,player(),TIME.isoformat(),FEATURES),(name,{}))
        self.assertEqual(command('volume',0,player(),TIME.isoformat(),FEATURES),('volume_set',{'volume_level':0}))

    def test_unavailable_stale_or_unauthorized_shape_rejected(self):
        for row in [player(mask=0),player(state='unavailable'),player(restored=True)]:
            self.assertIsNone(command('play',None,row,TIME.isoformat(),FEATURES))
        self.assertIsNone(command('play',None,player(),'2026-12-20T00:00:00Z',FEATURES))
        self.assertIsNone(command('remote','HOME',player(),TIME.isoformat(),FEATURES))
        for value in [True, float('nan'),2,'0.5']:
            self.assertIsNone(command('volume',value,player(),TIME.isoformat(),FEATURES))

    def test_sonos_singleton_exact_current_and_reverse_claim(self):
        module=run_path(str(Path(__file__).resolve().parents[2] /
                            'custom_components/pilotsuite_single_action/media_command.py'))
        allowed=module['sonos_singleton_group']
        target='media_player.target';peer='media_player.peer'
        def state(entity,group,**attrs):
            row=player(group_members=group,**attrs);row.entity_id=entity;return row
        singleton=state(target,[target])
        self.assertTrue(allowed(target,singleton,[state(peer,[peer])]))
        for group in (None,[],[peer],[target,peer],[target,target],"x"):
            self.assertFalse(allowed(target,state(target,group),[]))
        self.assertFalse(allowed(target,state(target,[target],restored=True),[]))
        self.assertFalse(allowed(target,state(peer,[target]),[]))
        self.assertFalse(allowed(target,singleton,[state(peer,[peer,target])]))
        self.assertFalse(allowed(target,singleton,[state(peer,[target])]))
        self.assertTrue(allowed(target,singleton,[None,singleton,state(peer,[peer])]))

    def test_controller_is_exact_unique_adb_remote_and_fixed_keys_only(self):
        module=run_path(str(Path(__file__).resolve().parents[2] /
                            'custom_components/pilotsuite_single_action/media_command.py'))
        match,keys=module['matching_androidtv_remote'],module['ANDROIDTV_KEYS']
        def row(entity,device='tv',entry='conf',area=None,platform='androidtv'):
            return SimpleNamespace(entity_id=entity,domain=entity.split('.')[0],
                device_id=device,config_entry_id=entry,area_id=area,platform=platform,disabled=False,hidden_by=None)
        player=row('media_player.tv',area='office')
        remote=row('remote.tv')
        foreign=row('remote.foreign',device='other')
        self.assertEqual(match(player,[remote,foreign],lambda _:True,lambda _:True),'remote.tv')
        self.assertIsNone(match(player,[remote],lambda _:False,lambda _:True))
        self.assertIsNone(match(player,[remote],lambda _:True,lambda _:False))
        self.assertIsNone(match(player,[row('remote.other',entry='different')],lambda _:True,lambda _:True))
        self.assertIsNone(match(player,[row('remote.other',area='other')],lambda _:True,lambda _:True))
        self.assertIsNone(match(player,[remote,row('remote.ambiguous')],lambda _:True,lambda _:True))
        self.assertEqual(keys['select'],'CENTER')
        self.assertNotIn('shell',keys)

    def test_exact_power_and_reported_source_only(self):
        features=FEATURES|{'source':2048,'turn_on':128,'turn_off':256}
        mask=16389|2048|128|256
        row=player(mask,source_list=['HDMI 1','Streaming'])
        self.assertEqual(command('source','Streaming',row,TIME.isoformat(),features),('select_source',{'source':'Streaming'}))
        for value in ['Other','HDMI 1 ',None,True]:
            self.assertIsNone(command('source',value,row,TIME.isoformat(),features))
        for sources in [['HDMI 1','HDMI 1'],['','Streaming'],[1,'Streaming'],['Streaming\n']]:
            self.assertIsNone(command('source','Streaming',player(mask,source_list=sources),TIME.isoformat(),features))
        self.assertIsNone(command('source','Streaming',player(16389,source_list=['Streaming']),TIME.isoformat(),features))
        self.assertIsNone(command('source','Streaming',row,'2026-12-20T00:00:00Z',features))
        self.assertEqual(command('turn_off',None,row,TIME.isoformat(),features),('turn_off',{}))
        self.assertIsNone(command('turn_on',None,row,TIME.isoformat(),features))
        self.assertEqual(command('turn_on',None,player(mask,'off'),TIME.isoformat(),features),('turn_on',{}))
        self.assertIsNone(command('turn_off',None,player(mask,'off'),TIME.isoformat(),features))

    def test_exact_directional_volume_requires_step_feature_and_current_active_state(self):
        features=FEATURES|{'volume_up':1024,'volume_down':1024}
        for kind in ('volume_up','volume_down'):
            self.assertEqual(command(kind,None,player(1024),TIME.isoformat(),features),(kind,{}))
            for row in (player(4),player(1024,'off'),player(1024,'standby'),player(1024,'unknown'),player(1024,restored=True),player(1024,assumed_state=True)):
                self.assertIsNone(command(kind,None,row,TIME.isoformat(),features))
            self.assertIsNone(command(kind,.2,player(1024),TIME.isoformat(),features))
            self.assertIsNone(command(kind,None,player(1024),'2026-12-20T00:00:00Z',features))

    def test_directional_volume_requires_direct_integration_and_no_peer_claim(self):
        check=run_path(str(Path(__file__).resolve().parents[2] /
                           'custom_components/pilotsuite_single_action/media_command.py'))['direct_volume_step']
        entity='media_player.tv'
        def state(id=entity,**attrs):
            row=player(1024,**attrs);row.entity_id=id;return row
        def entry(platform):return SimpleNamespace(entity_id=entity,platform=platform)
        for platform in ('androidtv','androidtv_remote'):
            self.assertTrue(check(entity,entry(platform),state(),[]))
            self.assertTrue(check(entity,entry(platform),state(group_members=[entity]),[]))
        for platform in ('sonos','group','universal','unknown'):
            self.assertFalse(check(entity,entry(platform),state(),[]))
        for group in ([],[entity,'media_player.foreign'],['media_player.foreign'],[entity,entity],'invalid'):
            self.assertFalse(check(entity,entry('androidtv'),state(group_members=group),[]))
        self.assertFalse(check(entity,entry('androidtv'),state(),[state('media_player.foreign',group_members=[entity])]))
