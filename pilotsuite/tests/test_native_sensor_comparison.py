"""Pure native workspace binding, opaque proofs, strict read-only selection."""
from datetime import datetime, timedelta, timezone
from copy import deepcopy
import importlib
from pathlib import Path
import sys
import types
import unittest
import json
from types import SimpleNamespace as N

package = types.ModuleType("ps_native_sensor_comparison_fixture")
package.__path__ = [str(Path(__file__).resolve().parents[2] / "custom_components/pilotsuite_single_action")]
sys.modules[package.__name__] = package
adapter = importlib.import_module(package.__name__ + ".native_sensor_comparison")
NOW=datetime(2026,12,24,5,50,tzinfo=timezone.utc)
ANCHOR='binary_sensor.office'
REF='sensor.reference'
PEER='sensor.peer'
KEY=b'a'*32


def row(entity,number,*,kind='temperature',unit='°C',area='office',device=None):
    return N(entity_id=entity,id=f'{number:032x}',unique_id=f'unique{number}',platform='fixture',
             domain=entity.split('.')[0],device_class=kind,unit_of_measurement=unit,original_device_class=None,
             area_id=area,device_id=device,disabled=False,hidden_by=None,labels={'office-tag'})


def state(entity,value,unit='°C',kind='temperature',age=30):
    stamp=NOW-timedelta(seconds=age)
    return N(entity_id=entity,state=str(value),attributes={'unit_of_measurement':unit,'device_class':kind,'secret':'never allowed'},
             last_reported=stamp,last_changed=stamp-timedelta(days=1),last_updated=stamp-timedelta(hours=1))


class FakeLoop:
    def __init__(self):
        self.now=0;self.timers=[]
    def time(self):return self.now
    def call_at(self,deadline,callback):
        timer=N(deadline=deadline,callback=callback,cancelled=False)
        timer.cancel=lambda:setattr(timer,'cancelled',True)
        self.timers.append(timer)
        return timer
    def advance(self,seconds):
        self.now+=seconds
        for timer in list(self.timers):
            if not timer.cancelled and timer.deadline<=self.now:
                timer.cancelled=True;timer.callback()
    def active(self):return [timer for timer in self.timers if not timer.cancelled]


class NativeSensorComparisonTest(unittest.TestCase):
    def setUp(self):
        self.reg={ANCHOR:row(ANCHOR,1),REF:row(REF,2),PEER:row(PEER,3)}
        self.reg[ANCHOR].labels.add('habitus_zone')
        self.states={REF:state(REF,20),PEER:state(PEER,23)}
        self.sources={'rows':[(self.reg[e],self.states[e]) for e in (REF,PEER)],
                      'ids':{r.id:1 for r in self.reg.values()},'entities':{e:1 for e in self.reg}}
        self.listing={'visual_id':'registry:'+self.reg[ANCHOR].id,
                      'sensors':{'truncated':False,'items':[{'entity':e,'unit':'°C'} for e in (REF,PEER)]},
                      'label_membership':{'truncated':False,'items':[{'entity':e,'relation':'assignment','label_ids':['office-tag']} for e in (REF,PEER)]}}
        self.allowed=set(self.reg);self.lookups=[];self.devices={};self.areas={'office':N(id='office'),'hall':N(id='hall')}

    def lookup(self,e):
        self.lookups.append(e);return self.reg.get(e)

    def call(self,**kwargs):
        return adapter.workspace_sensor_comparison(**{'key':KEY,'actor':'user','session':'session','anchor':ANCHOR,
            'listing':self.listing,'sources':self.sources,'lookup':self.lookup,'device_lookup':self.devices.get,
            'area_lookup':self.areas.get,'can_read':lambda e:e in self.allowed,'evaluated_at':NOW,**kwargs})

    def choices(self):
        return {r['entity']:r for r in self.call()['choices']}

    def pair(self):
        choices=self.choices()
        return {role:{'entity':e,'proof':choices[e]['proof']} for role,e in (('reference',REF),('peer',PEER))}

    def test_exact_choice_and_pair_only_closed_projection(self):
        choices=self.choices();self.assertEqual(set(choices),{REF,PEER})
        for r in choices.values():
            self.assertEqual(set(r),{'entity','kind','unit','proof'});self.assertEqual(len(r['proof']),64)
        self.assertNotIn('unique',json.dumps(choices));self.assertNotIn('never allowed',json.dumps(choices))
        result=self.call(selected=self.pair());self.assertEqual(result['difference_peer_minus_reference'],3)
        self.assertNotIn('never allowed',json.dumps(result));self.assertNotIn('unique',json.dumps(result))
        self.assertIsNone(self.call(selected={'reference':self.pair()['reference'],'peer':self.pair()['reference']}))
        # Every state is from the collector; no state/read callback exists.
        self.assertEqual(set(self.lookups),{ANCHOR,REF,PEER})

    def test_revoked_scope_before_selected_registry_lookup(self):
        pair=self.pair();self.allowed.remove(PEER);self.lookups.clear()
        self.assertIsNone(self.call(selected=pair));self.assertNotIn(PEER,self.lookups)
        self.allowed.remove(ANCHOR);self.lookups.clear();self.assertIsNone(self.call(selected=pair));self.assertEqual(self.lookups,[])

    def test_token_binds_session_actor_key_anchor_and_exact_registry_revision(self):
        pair=self.pair()
        for update in ({'session':'other'},{'actor':'other'},{'key':b'z'*32},{'anchor':'binary_sensor.foreign'}):
            self.assertIsNone(self.call(selected=pair,**update))
        self.reg[PEER].unique_id='new-id';self.assertIsNone(self.call(selected=pair))
        self.reg[PEER].unique_id='unique3';self.assertIsNotNone(self.call(selected=pair))
        self.reg[ANCHOR].unique_id='new-anchor';self.assertIsNone(self.call(selected=pair))
        self.reg[ANCHOR].unique_id='unique1';self.reg[PEER]=row(PEER,3);self.assertIsNone(self.call(selected=pair),'captured row not current registry object')
        self.sources['rows'][1]=(self.reg[PEER],self.states[PEER]);self.reg[PEER].id=f'{4:032x}';self.sources['ids'][self.reg[PEER].id]=1
        self.assertIsNone(self.call(selected=pair),'renamed/recreated ID invalidates old token')

    def test_effective_area_and_device_scope_no_coloc_fallback(self):
        pair=self.pair();self.reg[PEER].area_id='hall';self.assertIsNone(self.call(selected=pair));self.assertEqual(self.choices(),{})
        self.reg[PEER].area_id=None;self.reg[PEER].device_id='d';self.devices['d']=N(id='d',disabled_by=None,area_id='office')
        self.assertIsNotNone(self.call(selected=self.pair()))
        self.reg[PEER].area_id='hall';self.assertEqual(self.choices(),{},'explicit entity area takes precedence')
        self.reg[PEER].area_id=None;self.devices['d'].disabled_by='integration';self.assertEqual(self.choices(),{})
        self.devices['d'].disabled_by=None;del self.areas['office'];self.assertIsNone(self.call())

    def test_no_ambiguous_or_foreign_roster_and_registry_counts(self):
        pair=self.pair()
        for key in ('sensors','label_membership'):
            mutated=deepcopy(self.listing);mutated[key]['truncated']=True
            self.assertIsNone(self.call(listing=mutated,selected=pair))
            mutated=deepcopy(self.listing);mutated[key]['items'].append(mutated[key]['items'][1]);self.assertIsNone(self.call(listing=mutated,selected=pair))
        mutated=deepcopy(self.listing);mutated['label_membership']['items'][1]['label_ids']=['foreign-tag'];self.assertIsNone(self.call(listing=mutated,selected=pair))
        self.sources['ids'][self.reg[PEER].id]=2;self.assertIsNone(self.call(selected=pair));self.sources['ids'][self.reg[PEER].id]=1
        self.sources['entities'][PEER]=2;self.assertIsNone(self.call(selected=pair));self.sources['entities'][PEER]=1
        self.sources['rows'].append(self.sources['rows'][1]);self.assertIsNone(self.call(selected=pair))

    def test_exact_current_report_units_age_and_no_unknown_fallback(self):
        pair=self.pair();self.states[PEER].attributes['unit_of_measurement']='°F'
        self.listing['sensors']['items'][1]['unit']='°F';self.states[PEER].state='68'
        self.assertIsNone(self.call(selected=pair),'old display-unit proof fails')
        self.assertAlmostEqual(self.call(selected=self.pair())['difference_peer_minus_reference'],0)
        self.states[PEER].last_reported=None;self.assertIsNone(self.call(selected=self.pair()))
        self.states[PEER]=state(REF,23);self.sources['rows'][1]=(self.reg[PEER],self.states[PEER]);self.assertEqual(self.choices(),{})
        self.states[PEER]=state(PEER,23,age=301);self.sources['rows'][1]=(self.reg[PEER],self.states[PEER]);self.listing['sensors']['items'][1]['unit']='°C'
        self.assertIsNone(self.call(selected=self.pair()))


    def test_pair_witness_stable_on_repeated_report_distinct_on_actual_change(self):
        pair=self.pair();witness={}
        original=self.call(selected=pair)
        self.assertEqual(self.call(selected=pair,witness_out=witness),original)
        proof=witness['sensor_comparison_witness']
        self.assertEqual(set(proof),{'schema','basis','reference','peer'})
        self.assertEqual(proof['schema'],'pilotsuite/sensor-comparison-witness/1')
        self.assertEqual(proof['basis'],'ha_state_machine_change_timestamps_only')
        for role,entity in (('reference',REF),('peer',PEER)):
            self.assertEqual(proof[role],{'entity':entity,
                'last_changed':self.states[entity].last_changed.isoformat(timespec='microseconds'),
                'last_updated':self.states[entity].last_updated.isoformat(timespec='microseconds')})
        self.assertNotIn('secret',json.dumps(witness));self.assertNotIn('unique',json.dumps(witness))
        self.states[PEER].last_reported+=timedelta(seconds=5)
        repeated=self.call(selected=pair,witness_out=witness)
        self.assertNotEqual(repeated['peer']['last_reported'],original['peer']['last_reported'])
        self.assertEqual(witness['sensor_comparison_witness'],proof)
        self.states[PEER].state='24'
        self.states[PEER].last_changed=self.states[PEER].last_updated=self.states[PEER].last_reported
        changed=self.call(selected=pair,witness_out=witness)
        self.assertEqual(changed['difference_peer_minus_reference'],4)
        self.assertNotEqual(witness['sensor_comparison_witness']['peer'],proof['peer'])
        self.states[PEER].last_updated+=timedelta(microseconds=1)
        self.states[PEER].last_reported=self.states[PEER].last_updated
        self.call(selected=pair,witness_out=witness)
        self.assertNotEqual(witness['sensor_comparison_witness']['peer']['last_updated'],
                            witness['sensor_comparison_witness']['peer']['last_changed'])

    def test_pair_witness_requires_complete_ordered_scoped_actual_timestamps(self):
        pair=self.pair();witness={'stale':True};state=self.states[PEER]
        old=state.last_changed
        for bad in (None,old.replace(tzinfo=None),NOW+timedelta(seconds=1),state.last_updated+timedelta(microseconds=1)):
            state.last_changed=bad
            self.call(selected=pair,witness_out=witness)
            self.assertEqual(witness,{})
        state.last_changed=old.astimezone(timezone(timedelta(hours=2)))
        self.assertIsNotNone(self.call(selected=pair,witness_out=witness))
        self.assertEqual(witness['sensor_comparison_witness']['peer']['last_changed'],old.isoformat(timespec='microseconds'))
        state.attributes['restored']=True
        self.assertIsNone(self.call(selected=pair,witness_out=witness));self.assertEqual(witness,{})
        del state.attributes['restored'];state.entity_id=REF
        self.assertIsNone(self.call(selected=pair,witness_out=witness));self.assertEqual(witness,{})
        state.entity_id=PEER;self.allowed.remove(PEER)
        self.assertIsNone(self.call(selected=pair,witness_out=witness));self.assertEqual(witness,{})
        self.allowed.add(PEER);state.attributes['unit_of_measurement']='°F'
        self.assertIsNone(self.call(selected=pair,witness_out=witness));self.assertEqual(witness,{})
        state.attributes['unit_of_measurement']='°C'
        self.assertIsNotNone(self.call(witness_out=witness));self.assertEqual(witness,{})

    def test_exact_lease_one_use_repeat_report_and_same_time_aba(self):
        cache=adapter.SensorComparisonLeases(FakeLoop());conn=object();out={}
        def choices():
            result=self.call(lease_cache=cache,connection=conn,choices_witness=True,witness_out=out)
            witness=out['sensor_comparison_choices_witness']
            byid={r['entity']:r for r in result['choices']}
            pair={role:{'entity':e,'proof':byid[e]['proof']} for role,e in (('reference',REF),('peer',PEER))}
            self.assertEqual(set(witness),{'schema','basis','lease','expires_in_seconds','truncated','items'})
            self.assertEqual(len(witness['lease']),64);self.assertEqual(witness['expires_in_seconds'],60)
            self.assertEqual({row['entity'] for row in witness['items']},{REF,PEER})
            self.assertNotIn('secret',json.dumps(witness));self.assertNotIn('unique',json.dumps(witness))
            self.assertNotEqual(pair,self.pair(),'new proof binds lease and witness')
            return pair,witness
        def compare(pair,witness,**overrides):
            args=dict(selected=pair,lease_cache=cache,connection=conn,lease_token=witness['lease'],witness_out=out)
            args.update(overrides)
            return self.call(**args)
        pair,witness=choices()
        self.assertIsNone(self.call(selected=pair),'leased HMAC cannot be used as old choice proof')
        self.states[PEER].last_reported+=timedelta(seconds=5)
        self.assertIsNone(compare(pair,witness,connection=object()))
        self.assertIsNone(compare(pair,witness,actor='other'))
        self.assertIsNone(compare(pair,witness,session='other'))
        self.assertIsNone(compare(pair,witness,anchor='binary_sensor.other'))
        self.assertIsNotNone(compare(pair,witness))
        byid={item['entity']:item for item in witness['items']}
        self.assertEqual(out['sensor_comparison_witness']['peer'],byid[PEER])
        self.assertIsNone(compare(pair,witness),'one-use')
        pair,witness=choices()
        # Even identical timestamps and value on a replacement State object
        # are not the originally observed object (actual changed/restore ABA).
        replacement=deepcopy(self.states[PEER]);self.states[PEER]=replacement
        self.sources['rows'][1]=(self.reg[PEER],replacement)
        self.assertIsNone(compare(pair,witness));self.assertEqual(out,{})
        pair,witness=choices();replacement.last_updated=replacement.last_changed
        self.assertIsNone(compare(pair,witness),'same object but changed witness denied')
        pair,witness=choices();self.allowed.remove(PEER)
        self.assertIsNone(compare(pair,witness));self.assertEqual(out,{})
        self.allowed.add(PEER);self.assertIsNone(compare(pair,witness),'revoked attempt consumed')
        pair,witness=choices();self.reg[PEER].unique_id='new'
        self.assertIsNone(compare(pair,witness));self.assertEqual(out,{})

    def test_lease_cache_expiry_without_requests_eviction_and_replacement(self):
        loop=FakeLoop();cache=adapter.SensorComparisonLeases(loop);conn=object();scope=(conn,'a','s','z')
        entry={'sensor.a':(object(),'proof',{})}
        first=cache.issue(scope,entry);loop.advance(1);second=cache.issue(scope,entry)
        self.assertNotEqual(first,second);self.assertIsNone(cache.take(scope,first));self.assertEqual(len(loop.active()),1)
        self.assertIsNone(cache.take((object(),'a','s','z'),second))
        many=[(object(),'a','s','z') for _ in range(8)]
        tokens=[cache.issue(s,entry) for s in many]
        self.assertEqual(len(cache._leases),8);self.assertIsNone(cache.take(scope,second))
        self.assertEqual(len(loop.active()),1)
        self.assertEqual(cache.take(many[-1],tokens[-1]),entry)
        loop.advance(59);self.assertEqual(len(cache._leases),7)
        loop.advance(1);self.assertEqual(len(cache._leases),0);self.assertEqual(loop.active(),[])
        self.assertIsNone(cache.take(many[0],tokens[0]))

    def test_lease_truncation_explicit_bounded_and_no_partial_witness(self):
        cache=adapter.SensorComparisonLeases(FakeLoop());out={};conn=object()
        for i in range(128):
            entity=f'sensor.extra_{i:03d}';r=row(entity,i+4);st=state(entity,20)
            self.reg[entity]=r;self.states[entity]=st;self.allowed.add(entity)
            self.sources['rows'].append((r,st));self.sources['ids'][r.id]=1;self.sources['entities'][entity]=1
            self.listing['sensors']['items'].append({'entity':entity,'unit':'°C'})
            self.listing['label_membership']['items'].append({'entity':entity,'relation':'assignment','label_ids':['office-tag']})
        result=self.call(choices_witness=True,lease_cache=cache,connection=conn,witness_out=out)
        witness=out['sensor_comparison_choices_witness']
        self.assertTrue(witness['truncated']);self.assertEqual(len(result['choices']),128)
        self.assertEqual(len(witness['items']),128);self.assertEqual(len(cache._leases),1)
        self.assertEqual(len(next(iter(cache._leases.values()))[2]),128)
        self.assertEqual([r['entity'] for r in result['choices']],[r['entity'] for r in witness['items']])
        for item in self.states.values():item.last_changed=None
        self.assertEqual(self.call(choices_witness=True,lease_cache=cache,connection=conn,witness_out=out),{'choices':[]})
        self.assertEqual(out,{});self.assertEqual(len(cache._leases),0)

    def test_existing_workspace_sensor_collector_reuses_identical_state_reads(self):
        import ast
        source=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/native.py'
        fn=next(node for node in ast.parse(source.read_text()).body if isinstance(node,ast.FunctionDef) and node.name=='workspace_sensors')
        namespace={'ar':N(async_get=lambda _:N(async_get_area=lambda area:N(labels={'office-tag'}))),
                   'lr':N(async_get=lambda _:N(async_get_label=lambda tag:True)),'POLICY_READ':'read'}
        exec(compile(ast.Module(body=[fn],type_ignores=[]),str(source),'exec'),namespace)
        private='sensor.private';self.reg[private]=row(private,4);self.states[private]=state(private,99)
        for item in self.states.values():item.name=item.entity_id
        class StateMap(dict):
            def get(self,key,*args):
                reads.append(key);return super().get(key,*args)
        reads=[];hass=N(states=StateMap(self.states));registry=N(entities=self.reg,async_get=self.reg.get)
        user=N(permissions=N(check_entity=lambda entity,_policy:entity in self.allowed))
        scan=namespace['workspace_sensors'];ordinary=scan(hass,registry,user,ANCHOR);original_reads=list(reads);reads.clear()
        collected=[];with_collector=scan(hass,registry,user,ANCHOR,comparison_rows=collected)
        self.assertEqual(ordinary,with_collector);self.assertEqual(reads,original_reads);self.assertEqual(set(reads),{REF,PEER})
        self.assertEqual({r.entity_id for r,state in collected},{REF,PEER});self.assertTrue(all(state is self.states[r.entity_id] for r,state in collected))


    def test_existing_workspace_handler_auth_and_fresh_post_await_binding(self):
        import ast, asyncio
        from unittest.mock import patch
        source=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/native.py'
        tree=ast.parse(source.read_text())
        register=next(node for node in tree.body if isinstance(node,ast.AsyncFunctionDef) and node.name=='register')
        capability=next(node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name=='admin_discovery_capability')
        self.assertIn('ADMIN_ZONE_DISCOVERY_READY = False',source.read_text())
        self.assertIn('NATIVE_MANAGEMENT_WATCH_READY = False',source.read_text())
        fn=next(node for node in register.body if isinstance(node,ast.AsyncFunctionDef) and node.name=='workspace');fn.decorator_list=[]
        calls=[];results=[];self.user=N(id='user',is_admin=False,permissions=N(check_entity=lambda entity,_policy:entity in self.allowed))
        connection=N(refresh_token_id='session',send_error=lambda *args:results.append(('error',args)),send_result=lambda *args:results.append(('result',args)))
        async def principal(_):calls.append('principal');return self.user
        def listing(_hass,registry,user,anchor,**kwargs):
            calls.append('fresh' if 'comparison_sources' in kwargs else 'initial')
            if 'comparison_sources' in kwargs:kwargs['comparison_sources'].update(self.sources)
            return self.listing
        async def rooms(*args,**kwargs):calls.append('existing_subrooms');return [],None,[],()
        hass=N();reg=N(async_get=self.lookup);util=types.ModuleType('homeassistant.util');util.dt=N(utcnow=lambda:NOW)
        space={'__package__':package.__name__,'re':__import__('re'),'sensor_comparison_leases':adapter.SensorComparisonLeases(FakeLoop()),'source':N(_principal=principal,_active=lambda:True),'hass':hass,
               'er':N(async_get=lambda _:reg),'dr':N(async_get=lambda _:N(async_get=self.devices.get)),
               'ar':N(async_get=lambda _:N(async_get_area=self.areas.get)),
               'workspace_listing':listing,'existing_subrooms':rooms,'sensor_comparison_key':KEY,'POLICY_READ':'read',
               'ADMIN_ZONE_DISCOVERY_READY':False,'NATIVE_MANAGEMENT_WATCH_READY':False,'native_management_watches':None}
        exec(compile(ast.Module(body=[capability,fn],type_ignores=[]),str(source),'exec'),space)
        with patch.dict(sys.modules,{'homeassistant.util':util}):
            async def invoke(msg):await space['workspace'](hass,connection,{'id':1,'anchor':ANCHOR,**msg})
            asyncio.run(invoke({'sensor_comparison_choices':True}));self.assertEqual(calls,['principal','initial','existing_subrooms','principal','fresh']);self.assertEqual(results[-1][0],'result');self.assertEqual(set(results[-1][1][1]),{'sensor_comparison_choices'})
            choices=results[-1][1][1]['sensor_comparison_choices']['choices'];self.assertEqual(len(choices),2)
            byid={r['entity']:r for r in choices};pair={role:{'entity':e,'proof':byid[e]['proof']} for role,e in (('reference',REF),('peer',PEER))}
            calls.clear();asyncio.run(invoke({'sensor_comparison':pair}));self.assertEqual(calls,['principal','initial','existing_subrooms','principal','fresh']);self.assertEqual(results[-1][1][1]['sensor_comparison']['difference_peer_minus_reference'],3)
            self.assertEqual(set(results[-1][1][1]),{'sensor_comparison'},'old pair envelope unchanged')
            calls.clear();asyncio.run(invoke({'sensor_comparison':pair,'sensor_comparison_witness':True}))
            self.assertEqual(calls,['principal','initial','existing_subrooms','principal','fresh'])
            self.assertEqual(set(results[-1][1][1]),{'sensor_comparison','sensor_comparison_witness'})
            self.assertEqual(results[-1][1][1]['sensor_comparison_witness']['peer']['entity'],PEER)
            self.states[PEER].last_changed=None
            calls.clear();asyncio.run(invoke({'sensor_comparison':pair,'sensor_comparison_witness':True}))
            self.assertEqual(set(results[-1][1][1]),{'sensor_comparison'},'partial witness omitted; no downgrade claim')
            self.states[PEER].last_changed=self.states[PEER].last_updated
            calls.clear();asyncio.run(invoke({'sensor_comparison_choices':True,'sensor_comparison_choices_witness':True}))
            self.assertEqual(calls,['principal','initial','existing_subrooms','principal','fresh'])
            envelope=results[-1][1][1];self.assertEqual(set(envelope),{'sensor_comparison_choices','sensor_comparison_choices_witness'})
            proof=envelope['sensor_comparison_choices_witness'];byid={r['entity']:r for r in envelope['sensor_comparison_choices']['choices']}
            leased_pair={role:{'entity':e,'proof':byid[e]['proof']} for role,e in (('reference',REF),('peer',PEER))}
            msg={'sensor_comparison':leased_pair,'sensor_comparison_witness':True,'sensor_comparison_lease':proof['lease']}
            calls.clear();asyncio.run(invoke(msg));self.assertEqual(calls,['principal','initial','existing_subrooms','principal','fresh'])
            self.assertEqual(set(results[-1][1][1]),{'sensor_comparison','sensor_comparison_witness'})
            calls.clear();asyncio.run(invoke(msg));self.assertEqual(results[-1][0],'error')
            calls.clear();asyncio.run(invoke({'sensor_comparison_choices':True,'sensor_comparison_choices_witness':True}))
            envelope=results[-1][1][1];proof=envelope['sensor_comparison_choices_witness']
            byid={r['entity']:r for r in envelope['sensor_comparison_choices']['choices']}
            leased_pair={role:{'entity':e,'proof':byid[e]['proof']} for role,e in (('reference',REF),('peer',PEER))}
            msg={'sensor_comparison':leased_pair,'sensor_comparison_witness':True,'sensor_comparison_lease':proof['lease']}
            def changed_listing(*args,**kwargs):
                value=listing(*args,**kwargs)
                return {**value,'changed':True} if 'comparison_sources' in kwargs else value
            space['workspace_listing']=changed_listing
            asyncio.run(invoke(msg));self.assertEqual(results[-1][0],'error')
            space['workspace_listing']=listing
            asyncio.run(invoke(msg));self.assertEqual(results[-1][0],'error','failed fresh scope consumed its bound lease')
            for invalid in ({'sensor_comparison_choices_witness':True},{'sensor_comparison_choices':True,'sensor_comparison_choices_witness':False},
                            {'sensor_comparison_choices':True,'sensor_comparison_lease':proof['lease']},
                            {'sensor_comparison':leased_pair,'sensor_comparison_lease':proof['lease']},
                            {'sensor_comparison':leased_pair,'sensor_comparison_witness':True,'sensor_comparison_lease':'malformed'}):
                calls.clear();asyncio.run(invoke(invalid));self.assertEqual(calls,['principal']);self.assertEqual(results[-1][0],'error')
            for extra in ({'sensor_comparison_witness':True},{'sensor_comparison_choices':True,'sensor_comparison_witness':True},
                          {'sensor_comparison':pair,'sensor_comparison_witness':False},
                          {'sensor_comparison':pair,'sensor_comparison_witness':True,'include_history_sources':True}):
                calls.clear();asyncio.run(invoke(extra));self.assertEqual(calls,['principal']);self.assertEqual(results[-1][0],'error')
            calls.clear();asyncio.run(invoke({'sensor_comparison':pair,'include_history_sources':True}));self.assertEqual(calls,['principal']);self.assertEqual(results[-1][0],'error')
            async def revoked_rooms(*a,**kw):calls.append('existing_subrooms');self.allowed.remove(PEER);return [],None,[],()
            space['existing_subrooms']=revoked_rooms;calls.clear();asyncio.run(invoke({'sensor_comparison':pair}));self.assertEqual(results[-1][0],'error');self.assertEqual(calls,['principal','initial','existing_subrooms','principal','fresh'])


if __name__=='__main__':unittest.main()
