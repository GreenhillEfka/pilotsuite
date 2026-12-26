"""Exact current direct membership scope and finite status, no HA boot/reads."""
import ast
import copy
from datetime import datetime, timedelta, timezone
import importlib
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace as N
from unittest import IsolatedAsyncioTestCase
from unittest.mock import Mock

NATIVE=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action'
package=ModuleType('finite_assignment_fixture');package.__path__=[str(NATIVE)];sys.modules[package.__name__]=package
arrival=importlib.import_module(package.__name__+'.arrival_observation')
sessions=importlib.import_module(package.__name__+'.finite_learning_sessions')
review=importlib.import_module(package.__name__+'.finite_learning_review')
labels=importlib.import_module(package.__name__+'.zone_label_membership')

class AssignmentReceipt(IsolatedAsyncioTestCase):
    async def test_complete_prior_evidence_withdrawn_on_loss_of_direct_assignment(self):
        anchor='binary_sensor.fixture_zone';old='light.original';new='light.newly_assigned'
        inherited='light.inherited';foreign='light.shared';unlabeled='light.unlabeled'
        declared={old,new,inherited,foreign,unlabeled}
        other_anchor='binary_sensor.other_zone';tag='fixture_zone';other_tag='other_zone'
        registry_rows={key:N(entity_id=key,platform='fixture',disabled=False,hidden_by=None,labels=set()) for key in declared}
        registry_rows[old].labels={tag};registry_rows[foreign].labels={tag,other_tag}
        def membership():return labels.project_zone_label_membership(registry_rows.values(),anchor=anchor,
            tag_owners={tag:{anchor},other_tag:{other_anchor}},readable_anchors={anchor,other_anchor},can_read=lambda _:True)
        def listing(*_):return {'visual_id':'registry:'+('a'*32),'members':[{'entity':key} for key in sorted(declared)],'label_membership':membership()}
        self.assertEqual({row['entity']:row['relation'] for row in membership()['items']},{old:'assignment',foreign:'shared_assignment'})
        user=N(id='fixture',is_active=True,is_admin=True,system_generated=False,permissions=N(check_entity=lambda *_:True));connection=N(subscriptions={})
        registry=N(async_get=registry_rows.get)
        checked=[];target=lambda _h,_a,key:(checked.append(key) or N(member_id=key,registry_id=key,revision='r1'),None)
        recorder=Mock(return_value=N(is_running=True,enabled=True,recording=True,exclude_event_types=set(),entity_filter=lambda _:True))
        source=N(workspace_entry_id='fixture',_active=lambda:True)
        # Execute the actual production scope resolver, leaving stock registry,
        # current binding and Recorder capability at bounded existing seams.
        node=next(n for n in ast.walk(ast.parse((NATIVE/'native_finite_learning.py').read_text())) if isinstance(n,ast.FunctionDef) and n.name=='scope_for')
        from hashlib import sha256
        import re
        scope_ns={'Scope':arrival.Scope,'source':source,'hass':object(),'registry':registry,'re':re,'sha256':sha256,
                  'finite_learning_supported':lambda *_:True,'workspace_listing':listing,'current':target,
                  '_EXCLUDED':{'group','template','switch_as_x'},'POLICY_READ':'read','POLICY_CONTROL':'control',
                  'get_instance':recorder,'EVENT_STATE_CHANGED':'state_changed','review_scope':lambda _u,_a,eligible:(tuple(sorted(eligible)),'rules-revision')}
        exec(compile(ast.Module(body=[node],type_ignores=[]),str(NATIVE/'native_finite_learning.py'),'exec'),scope_ns)
        resolve_scope=lambda:scope_ns['scope_for'](user,anchor,'session')
        scope=resolve_scope();self.assertIsNotNone(scope);self.assertEqual(scope.lights,(old,));self.assertEqual(checked,[old]);self.assertEqual(scope.review_lights,(old,))
        now=datetime(2026,1,4,tzinfo=timezone.utc)
        profile=sessions.empty_profile(scope)
        for day in (1,2,3):
            start=datetime(2026,1,day,tzinfo=timezone.utc)
            profile=sessions.add_window(profile,scope,(arrival.Episode((old,)),),start,start+timedelta(minutes=15))
            self.assertIsNotNone(profile)
        class Store:
            def __init__(self):self.data={'schema':1,'profiles':{sessions.profile_key(scope):copy.deepcopy(profile)}};self.saves=0
            async def async_load(self):return copy.deepcopy(self.data)
            async def async_save(self,value):self.saves+=1;self.data=copy.deepcopy(value)
        store=Store()
        async def resolve(conn,key):return resolve_scope() if conn is connection and key==anchor else None
        def allowed(conn,wanted):return conn is connection and resolve_scope()==wanted
        unexpected=Mock(side_effect=AssertionError('status may not start observation'))
        manager=sessions.FiniteLearningSessions(store=store,resolve=resolve,allowed=allowed,start_observer=unexpected,schedule=unexpected,now=lambda:now,review_projection=review.native_observed_review)
        response=await manager.command(connection,anchor,'status')
        self.assertEqual(response['status'],'enrolled');self.assertEqual(response['lights'],[old]);self.assertEqual(response['summary']['episodes'],3)
        self.assertEqual(response['summary']['observation_accounting']['utc_day_unallocated_episodes'],0)
        self.assertEqual(response['summary']['review']['status'],'observed_only')
        self.assertEqual(response['summary']['review']['lights'],[{'entity':old,'eligible_for_review':True,'qualified_observations':3,'manual':3,'no_action':0,'training_hit_days':2,'positive_holdout':True,'pattern_quality':{'status':'verification_pending','score':None,'training_days':2,'basis':'manual_arrival_share'},'recommend':False,'readiness_reason':'verification_pending'}])
        before=copy.deepcopy(store.data);checked.clear();calls=recorder.call_count
        # All entities are still in the broader member inventory. The old
        # light loses its direct tag (or becomes shared/mis-assigned); a
        # presence/rule guess must not preserve old learning or create a scope.
        registry_rows[old].labels={tag,other_tag}
        self.assertEqual({row['entity']:row['relation'] for row in membership()['items']},{old:'shared_assignment',foreign:'shared_assignment'})
        self.assertIsNone(await manager.command(connection,anchor,'status'))
        self.assertIsNone(await manager.command(connection,anchor,'start',scope.revision))
        self.assertEqual(checked,[]);self.assertEqual(recorder.call_count,calls)
        registry_rows[old].labels=set();registry_rows[foreign].labels={other_tag}
        self.assertEqual(membership(),{'items':[],'truncated':False})
        self.assertIsNone(await manager.command(connection,anchor,'status'))
        self.assertEqual(checked,[])
        # A newly directly assigned light is a different scope/consent. No
        # historical complete cohort or false absence transfers by room name.
        registry_rows[new].labels={tag}
        self.assertEqual(membership()['items'],[{'entity':new,'label_ids':[tag],'relation':'assignment'}])
        response=await manager.command(connection,anchor,'status')
        self.assertEqual(response['status'],'available');self.assertEqual(response['lights'],[new]);self.assertNotEqual(response['revision'],scope.revision);self.assertNotIn('summary',response)
        self.assertEqual(set(checked),{new});self.assertEqual(store.data,before);self.assertEqual(store.saves,0);unexpected.assert_not_called()
