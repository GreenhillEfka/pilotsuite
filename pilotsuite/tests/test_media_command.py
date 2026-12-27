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
    def test_stop_is_exact_advertised_active_ha_service_only(self):
        features=FEATURES|{'stop':4096}
        for state in ('playing','paused','buffering'):
            self.assertEqual(command('stop',None,player(4096,state),TIME.isoformat(),features),('media_stop',{}))
        for row in (player(1),player(4096,'off'),player(4096,'idle'),player(4096,'unknown'),
                    player(4096,restored=True),player(4096,assumed_state=True),
                    player(4096,group_members=['media_player.a','media_player.b'])):
            self.assertIsNone(command('stop',None,row,TIME.isoformat(),features))
        self.assertIsNone(command('stop',True,player(4096),TIME.isoformat(),features))
        self.assertIsNone(command('stop',None,player(4096),'2026-12-20T00:00:00Z',features))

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
        expected=module['expected_androidtv_remote']
        def row(entity,device='tv',entry='conf',area=None,platform='androidtv',identity=None):
            return SimpleNamespace(entity_id=entity,domain=entity.split('.')[0],
                device_id=device,config_entry_id=entry,area_id=area,platform=platform,disabled=False,hidden_by=None,
                id=identity or ('1' if entity.startswith('remote.') else '2')*32)
        player=row('media_player.tv',area='office')
        remote=row('remote.tv')
        foreign=row('remote.foreign',device='other',identity='3'*32)
        device=SimpleNamespace(id='tv',disabled_by=None,config_entries={'conf'},area_id='office')
        def pair(rows,permitted=lambda _:True,available=lambda _:True,scoped=('remote.tv',)):
            return match(player,[player,*rows],permitted,available,scoped=scoped,device=device)
        binding=pair([remote,foreign]);self.assertEqual(binding,{'entity':'remote.tv','registry_id':'1'*32})
        self.assertTrue(expected(binding,'remote.tv','1'*32))
        for entity,identity in ((None,None),('remote.tv',None),('remote.tv','3'*32),('remote.other','1'*32)):
            self.assertFalse(expected(binding,entity,identity))
        self.assertIsNone(pair([remote],permitted=lambda _:False))
        self.assertIsNone(pair([remote],available=lambda _:False))
        self.assertIsNone(pair([remote],scoped=()))  # no explicit zone, foreign, or shared
        self.assertIsNone(pair([row('remote.tv',entry='different')]))
        self.assertIsNone(pair([row('remote.tv',area='other')]))
        self.assertIsNone(pair([remote,row('remote.ambiguous',identity='3'*32)]))
        hidden=row('remote.hidden',identity='3'*32);hidden.hidden_by='user'
        self.assertIsNone(pair([remote,hidden]))
        self.assertIsNone(pair([remote,row('media_player.peer',identity='4'*32)]))
        self.assertIsNone(pair([remote,row('media_player.peer',entry='different',identity='4'*32)]))
        self.assertIsNone(pair([row('remote.tv',platform='androidtv_remote')]))
        replacement=pair([row('remote.tv',identity='5'*32)])
        self.assertFalse(expected(replacement,'remote.tv','1'*32))
        self.assertFalse(expected(pair([row('remote.new',identity='5'*32)],scoped=('remote.new',)),'remote.tv','1'*32))
        self.assertEqual(keys['select'],'CENTER')
        self.assertNotIn('shell',keys)

    def test_remote_command_requires_exact_rendered_identity_and_current_player(self):
        plan=run_path(str(Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/media_command.py'))['androidtv_remote_command']
        binding={'entity':'remote.tv','registry_id':'1'*32}
        sample=player();sample.entity_id='media_player.tv'
        request={'entity':sample.entity_id,'revision':TIME.isoformat(),'key':'home',
                 'remote_entity':'remote.tv','remote_registry_id':'1'*32}
        self.assertEqual(plan(binding,request,sample),{'entity_id':'remote.tv','command':['HOME']})
        for change in ({'remote_registry_id':'2'*32},{'remote_entity':'remote.other'},{'key':'shell'},
                       {'revision':'2026-01-01T00:00:00Z'},{'entity':'media_player.other'},{'source':'x'},{'value':None}):
            self.assertIsNone(plan(binding,request|change,sample))
        self.assertIsNone(plan(binding,{k:v for k,v in request.items() if not k.startswith('remote_')},sample))
        self.assertIsNone(plan({'entity':'remote.tv','registry_id':'2'*32},request,sample))
        for attrs in ({'assumed_state':True},{'restored':True}):
            other=player(**attrs);other.entity_id=sample.entity_id;self.assertIsNone(plan(binding,request,other))

    def test_remote_native_zone_projection_excludes_foreign_shared_unmarked(self):
        root=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action'
        project=run_path(str(root/'brain_device_scope.py'))['project_player_domains']
        def row(entity,area,labels,device=None):
            return SimpleNamespace(entity_id=entity,domain=entity.split('.')[0],area_id=area,labels=set(labels),
                                   disabled=False,hidden_by=None,device_id=device)
        owners=[row('binary_sensor.a','a',{'habitus_zone','a'}),row('binary_sensor.b','b',{'habitus_zone','b'})]
        areas={area:SimpleNamespace(labels={area}) for area in ('a','b')}
        devices={'dev':SimpleNamespace(id='dev',area_id='a',labels=set(),disabled_by=None)}
        remote=row('remote.tv',None,{'a'},'dev')
        def scoped():
            return project('binary_sensor.a',owners+[remote],areas.get,devices.get,lambda _:True,
                           lambda _:True,domains=('media_player','camera','remote'))['remote']
        self.assertEqual(scoped(),['remote.tv'])
        for tags in ({'b'},{'a','b'},set()):
            remote.labels=tags;self.assertEqual(scoped(),[])
        remote.labels={'a'};remote.area_id='b';self.assertEqual(scoped(),[])
        remote.area_id=None;remote.labels=set();devices['dev'].labels={'a'};self.assertEqual(scoped(),['remote.tv'])
        remote.labels={'b'};self.assertEqual(scoped(),[])
        remote.labels={'a'};devices['dev'].labels={'b'};self.assertEqual(scoped(),[])
        remote.labels=set();devices['dev'].labels={'a','b'};self.assertEqual(scoped(),[])
        devices['dev'].labels={'a'};devices['dev'].disabled_by='user';self.assertEqual(scoped(),[])
        devices['dev'].disabled_by=None;devices['dev'].area_id='b';self.assertEqual(scoped(),[])
        devices['dev'].area_id='a';owners.append(row('binary_sensor.dup',None,{'habitus_zone','a'}));self.assertEqual(scoped(),[])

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

    def test_explicit_mute_is_boolean_inverse_of_actual_awake_stock_state(self):
        features=FEATURES|{'mute':8}
        for current in (False,True):
            row=player(8,is_volume_muted=current)
            self.assertEqual(command('mute',not current,row,TIME.isoformat(),features),('volume_mute',{'is_volume_muted':not current}))
            for bad in (current,None,0,1,'true',[],{}):
                self.assertIsNone(command('mute',bad,row,TIME.isoformat(),features))
            self.assertIsNone(command('mute',not current,row,'2026-12-20T00:00:00Z',features))
        for row in (player(4,is_volume_muted=False),player(8),player(8,is_volume_muted=None),
                    player(8,is_volume_muted=0),player(8,is_volume_muted='false'),
                    player(8,'standby',is_volume_muted=False),player(8,'off',is_volume_muted=False),
                    player(8,'unknown',is_volume_muted=False),player(8,'unavailable',is_volume_muted=False),
                    player(8,is_volume_muted=False,restored=True),player(8,is_volume_muted=False,assumed_state=None)):
            self.assertIsNone(command('mute',True,row,TIME.isoformat(),features))
