"""Synthetic independent roster effects, no network/HA. Execute in overlay or exact original."""
from copy import deepcopy
from unittest import TestCase,main
from unittest.mock import patch
from tests import test_alpha200_active_effects as native
from tests.test_alpha200_active_effects import ctx,MOTION,LIGHT,HELPER
import ha_gateway as g

class Roster(TestCase):
 def setUp(self):
    f=self.f=native.ActiveEffects();f.setUp();self.addCleanup(f.doCleanups)
    self.raw=f.client.home;self.ids=[]
    for i,rid in enumerate(('6','7','8')):
        eid='binary_sensor.channel'+str(i);self.ids.append(eid)
        state=f.add_member(eid,rid,'off',{'device_class':'motion'})
        self.raw['entities'][-1].update(platform='test',unique_id='ch'+str(i))
        state.update(last_updated=f.iso(0),last_changed=f.iso(0));f.rows[eid]=state
    self.registry=lambda eid:next(r for r in self.raw['entities'] if r['entity_id']==eid)
    self.registry(MOTION).update(platform='group',unique_id='group_motion')
    f.rows[MOTION]['attributes'].update(entity_id=self.ids[:2],all=False)
    self.s=f.refresh();self.assertEqual(self.s['status'],'supplied');f.light()
    self.current=f.request('/events',{'ref':f.ref});self.assertEqual(len(self.current.get('active_effects',[])),3,self.current)
 def event(self,attrs,t=10):
    f=self.f;f.state(MOTION,t,'on',ctx('f'),attrs)
    return f.request('/events',{'ref':f.ref})
 def attrs(self,values=None,**changes):
    return dict(device_class='motion',entity_id=self.ids[:2] if values is None else values,all=False)|changes
 def check_change(self,attrs,t=10):
    out=self.event(attrs,t);self.assertEqual(out,{'status':'selection_expired'},out)
    fresh=self.f.refresh();self.assertEqual(fresh['status'],'supplied');self.assertEqual(fresh.get('active_effects',[]),[])
    self.assertFalse(self.f.client.writes);self.assertNotIn('_group_rosters',fresh['rows']);return fresh
 def test_same_count_roster_swaps(self):
    fresh=self.check_change(self.attrs([self.ids[0],self.ids[2]]))
    self.assertEqual(self.s['rows']['sensor_groups'],fresh['rows']['sensor_groups'])
 def test_operator_change_with_identical_roster(self):self.check_change(self.attrs(all=True))
 def test_operator_disappears_not_defaulted(self):
    a=self.attrs();a.pop('all');self.check_change(a)
 def test_duplicate_roster_unqualified(self):self.check_change(self.attrs([self.ids[0],self.ids[0]]))
 def test_missing_roster_unqualified(self):self.check_change({'device_class':'motion','all':False})
 def test_reorder_and_name_only_do_not_retire(self):
    r=self.event(self.attrs(list(reversed(self.ids[:2])),friendly_name='Renamed'))
    self.assertEqual(r['status'],'events');self.assertEqual(r['active_effects'],self.current['active_effects'])
    self.assertEqual(self.f.refresh()['active_effects'],self.current['active_effects'])
 def test_snapshot_without_event_same_size(self):
    self.f.rows[MOTION]['attributes']['entity_id']=[self.ids[0],self.ids[2]]
    old=self.f.ref;fresh=self.f.refresh();self.assertEqual(fresh.get('active_effects',[]),[])
    self.assertEqual(self.f.request('/events',{'ref':old}),{'status':'selection_expired'})
    self.assertEqual(self.f.request('/events',{'ref':self.f.ref})['status'],'events')
 def test_snapshot_identity_swap_same_entity_name(self):
    self.registry(self.ids[1])['unique_id']='different-native-id'
    old=self.f.ref;fresh=self.f.refresh();self.assertEqual(fresh.get('active_effects',[]),[])
    self.assertEqual(self.f.request('/events',{'ref':old}),{'status':'selection_expired'})
 def test_rollback_roster_cannot_reanimate_old_receipt(self):
    self.check_change(self.attrs([self.ids[0],self.ids[2]]))
    self.f.state(MOTION,11,'on',ctx('g'),self.attrs());self.assertEqual(self.f.request('/events',{'ref':self.f.ref}),{'status':'selection_expired'})
    self.assertEqual(self.f.refresh().get('active_effects',[]),[])
 def test_group_source_first_disclosed_live(self):
    f=self.f;self.registry(MOTION)['platform']='test';self.registry(MOTION)['unique_id']='leaf_motion'
    f.rows[MOTION]['attributes']=dict(device_class='motion');f.refresh()
    f.state(MOTION,10,'off',ctx('o'));f.state(HELPER,11,'off',ctx('p'));f.state(LIGHT,12,'off',ctx('q'))
    f.state(MOTION,13,'on',ctx('r'));r=ctx('s',ctx('r'));f.start('automation.presence',14,r,MOTION,run='fresh');f.call('input_boolean.turn_on',HELPER,15,r);f.state(HELPER,16,'on',r)
    self.assertEqual(len(f.effects()),1);self.check_change(self.attrs(),17)

 def test_old_timestamp_roster_event_does_not_replace_current_observation(self):
    f=self.f;old=deepcopy(f.rows[MOTION]);stale=deepcopy(old)
    stale.update(attributes=self.attrs([self.ids[0],self.ids[2]]),last_updated=f.iso(.5))
    f.send('state_changed',10,ctx('f'),dict(entity_id=MOTION,old_state=old,new_state=stale))
    out=f.request('/events',{'ref':f.ref})
    self.assertEqual(out['status'],'events');self.assertEqual(out['active_effects'],self.current['active_effects'])
 def test_snapshot_roster_change_with_concurrent_report_never_certifies_freshness(self):
    f=self.f;old=f.ref;f.rows[MOTION]['attributes']['entity_id']=[self.ids[0],self.ids[2]]
    read=f.app._snapshot_rows
    def concurrent(user,*a,**kw):
        rows=read(user,*a,**kw)
        f.state(LIGHT,10,'off',ctx('f',human=True));return rows
    with patch.object(f.app,'_snapshot_rows',side_effect=concurrent):
        out=f.request('/snapshot',extra={'X-PilotSuite-Window':'a'*32})
    self.assertFalse(out.get('active_effects'));self.assertNotIn('view_keys',out)
    self.assertFalse(out['rows']['health']['scope_valid']);self.assertFalse(out['rows']['health']['stream_valid'])
    self.assertEqual(f.request('/events',{'ref':old}),{'status':'selection_expired'})
    self.assertEqual(f.request('/events',{'ref':out['layout_ref']}),{'status':'selection_expired'})
    fresh=f.refresh();self.assertEqual(fresh['status'],'supplied');self.assertFalse(fresh.get('active_effects'))
    self.assertTrue(fresh['rows']['health']['scope_valid'])
 def test_new_nonowner_view_after_roster_event_cannot_adopt_health_or_receipts(self):
    f=self.f;old=f.ref;self.event(self.attrs([self.ids[0],self.ids[2]]))
    f.client.users[0].update(is_owner=False,group_ids=['system-admin'])
    view=f.request('/snapshot');self.assertEqual(view['status'],'supplied')
    self.assertNotIn('health',view['rows']);self.assertFalse(view.get('active_effects'))
    self.assertEqual(f.request('/events',{'ref':old}),{'status':'selection_expired'})
 def test_malformed_operator_never_equated_to_boolean(self):self.check_change(self.attrs(all='False'))

 def changed_leaf(self,attrs):
    f=self.f;f.state(self.ids[1],10,'off',ctx('f'),{'device_class':'motion',**attrs})
    self.assertEqual(f.request('/events',{'ref':f.ref}),{'status':'selection_expired'})
    self.assertFalse(f.refresh().get('active_effects'))
    self.assertFalse(f.client.writes)
 def test_leaf_nested_state_report(self):self.changed_leaf({'entity_id':[self.ids[2]],'all':False})
 def test_leaf_group_discriminator(self):self.changed_leaf({'is_group':True})
 def test_leaf_other_aggregate_marker(self):self.changed_leaf({'group_members':[self.ids[2]]})
 def test_unrelated_unused_leaf_marker_not_relevant(self):
    f=self.f;f.state(self.ids[2],10,'off',ctx('f'),{'device_class':'motion','entity_id':[self.ids[1]]})
    ev=f.request('/events',{'ref':f.ref});self.assertEqual(ev['status'],'events');self.assertEqual(ev['active_effects'],self.current['active_effects'])
 def test_old_child_marker_ignored_after_newer_leaf_report(self):
    f=self.f;child=self.ids[1];f.state(child,10,'off',ctx('f'),{'device_class':'motion','friendly_name':'Rename'})
    old=deepcopy(f.rows[child]);stale=deepcopy(old);stale.update(last_updated=f.iso(.5),attributes={'entity_id':[self.ids[2]]})
    f.send('state_changed',11,ctx('e'),dict(entity_id=child,old_state=old,new_state=stale))
    ev=f.request('/events',{'ref':f.ref});self.assertEqual(ev['status'],'events');self.assertEqual(ev['active_effects'],self.current['active_effects'])

if __name__=='__main__':main()
