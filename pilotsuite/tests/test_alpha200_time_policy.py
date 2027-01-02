"""Neutral native TOD/clock fixture and installed HTTP transport. No HA access."""
from copy import deepcopy
from unittest import TestCase
from unittest.mock import patch
from ha_time_policy import time_sources, resolve_time_policy, endpoint
from tests.new_domain import test_app_access as stock
USER=stock.USER
import json

def add(raw,eid,n,platform,attrs,state,area="test"):
    raw["entities"].append(dict(id=f"{600+n:032x}",entity_id=eid,platform=platform,area_id=area,
        unique_id=f"u{n}",config_entry_id=f"entry_{n}",labels=[],disabled_by=None,hidden_by=None))
    raw["states"].append(dict(entity_id=eid,state=state,attributes=attrs))

def inventory(raw):
    raw["areas"].append(dict(area_id="timebox",labels=[]))
    for n,(name,a,b) in enumerate((
        ("first","2027-01-02T00:00:00+01:00","2027-01-02T06:00:00+01:00"),
        ("second","2027-01-02T06:00:00+01:00","2027-01-02T09:00:00+01:00"),
        ("third","2027-01-02T09:00:00+01:00","2027-01-02T18:00:00+01:00"),
        ("fourth","2027-01-02T18:00:00+01:00","2027-01-03T00:00:00+01:00"),
        ("extra","2027-01-02T11:30:00+01:00","2027-01-02T13:00:00+01:00")),1):
        add(raw,"binary_sensor."+name,n,"tod",dict(after=a,before=b,friendly_name="same"),"off","timebox")
    for n,(name,value) in enumerate((("start","22:00:00"),("stop","06:00:00"),("early","02:15:00"),("late","02:45:00")),10):
        add(raw,"input_datetime."+name,n,"input_datetime",dict(has_date=False,has_time=True),value,"timebox")
    add(raw,"input_datetime.dated",21,"input_datetime",dict(has_date=True,has_time=True),"2027-01-02 12:00:00","timebox")
    add(raw,"binary_sensor.unknown",22,"tod",dict(after="invalid",before="invalid"),"unknown","timebox")
    return raw

def ref(source,phase=None):
    val={k:source[k] for k in ("member_id","revision")}
    return dict(phase=phase,**val) if phase else val

def plan(sources,extra=False):
    by={r["entity_id"]:r for r in sources}
    names={"nacht":"first","morgen":"second","tag":"third","abend":"fourth"}
    if extra:names["mittag"]="extra"
    return dict(phases=[ref(by["binary_sensor."+n],p) for p,n in names.items()],
                zone={"mode":"inherit"},module={"mode":"inherit"})

class Resolver(TestCase):
    def setUp(self):
        raw=inventory(dict(entities=[],states=[],areas=[],devices=[]))
        self.raw=raw
        self.sources=time_sources(raw)
    def test_midnight_and_overlap_are_half_open_and_not_hidden(self):
        baseline=plan(self.sources)
        clean=resolve_time_policy(self.sources,baseline)
        self.assertTrue(clean["issues"]["exclusive_phase"])
        self.assertEqual(clean["issues"]["gap_seconds"],0)
        self.assertEqual(clean["effective"][3]["before"],"00:00:00")
        conflict=resolve_time_policy(self.sources,plan(self.sources,True))
        self.assertFalse(conflict["issues"]["exclusive_phase"])
        self.assertEqual(conflict["issues"]["overlap"],[dict(phases=["tag","mittag"],seconds=5400)])
        self.assertFalse(conflict["configured_inheritance"])
        self.assertFalse(conflict["write_supported"])
        self.assertTrue(all(x["basis"]=="reported-interval" for x in conflict["effective"]))

    def test_zone_shift_module_restriction_reset_no_side_effects(self):
        baseline=plan(self.sources)
        original=deepcopy(baseline)
        zone=dict(baseline,zone={"mode":"shift","minutes":60})
        result=resolve_time_policy(self.sources,zone)
        self.assertEqual(result["effective"][0]["after"],"01:00:00")
        self.assertEqual(result["effective"][3]["before"],"01:00:00")
        self.assertTrue(result["issues"]["exclusive_phase"])
        self.assertTrue(all(w["origin"]=="zone" for w in result["effective"]))
        limited=dict(zone,module={"mode":"restrict","after":"22:00","before":"07:00"})
        media=resolve_time_policy(self.sources,limited)
        self.assertTrue(all(w["origin"]=="module" for w in media["effective"]))
        self.assertEqual(media["issues"]["gap_seconds"],15*3600)
        self.assertEqual(resolve_time_policy(self.sources,zone),result)
        self.assertEqual(baseline,original)
        self.assertEqual(resolve_time_policy(self.sources,dict(limited,module={"mode":"inherit"})),result)
        self.assertEqual(resolve_time_policy(self.sources,dict(limited,zone={"mode":"inherit"},module={"mode":"inherit"})),
                         resolve_time_policy(self.sources,baseline))

    def test_narrow_day_and_dead_windows_are_not_all_day_or_expanded(self):
        baseline=plan(self.sources)
        changed=dict(baseline,zone={"mode":"bounds","windows":{"morgen":{"after":"07:00","before":"09:00"}}})
        result=resolve_time_policy(self.sources,changed)
        self.assertEqual(result["issues"]["gap_seconds"],3600)
        limited=dict(changed,module={"mode":"restrict","after":"12:00","before":"13:00","phases":["morgen"]})
        res=resolve_time_policy(self.sources,limited)
        self.assertEqual(res["effective"],[])
        self.assertEqual(res["issues"]["gap_seconds"],86400)
        for bad in (dict(baseline,module={"mode":"restrict","after":"12:00","before":"12:00"}),
                    dict(baseline,zone={"mode":"bounds","windows":{"morgen":{"after":"07:00","before":"07:00"}}}),
                    dict(baseline,phases=[]),dict(baseline,module={"mode":"restrict","after":"24:00","before":"12:00"})):
            with self.assertRaises(ValueError):resolve_time_policy(self.sources,bad)

    def test_genuine_clock_sources_and_dst_anomalies_as_example_not_simulated_switches(self):
        by={r["entity_id"]:r for r in self.sources}
        base={"phases":[{"phase":"nacht","after":ref(by["input_datetime.early"]),
            "before":ref(by["input_datetime.late"])}],"zone":{"mode":"inherit"},"module":{"mode":"inherit"}}
        for day,mark in (("2027-03-28","nonexistent"),("2027-10-31","repeated"),("2027-02-01",None)):
            result=resolve_time_policy(self.sources,dict(base,sample_date=day),timezone_name="Europe/Berlin")
            self.assertEqual(result["effective"][0]["basis"],"native-clock")
            self.assertEqual({x["kind"] for x in result["issues"]["dst"]},{mark} if mark else set())
            self.assertEqual(result["mode"],"draft")
        overnight=dict(base,phases=[{"phase":"nacht","after":ref(by["input_datetime.start"]),
            "before":ref(by["input_datetime.stop"])}])
        result=resolve_time_policy(self.sources,overnight)
        self.assertEqual(result["effective"][0]["after"],"22:00:00")
        self.assertEqual(result["effective"][0]["before"],"06:00:00")
        self.assertEqual(result["issues"]["gap_seconds"],16*3600)

    def test_sources_missing_restored_dated_or_stale_never_become_zero(self):
        baseline=plan(self.sources)
        unknown=next(r for r in self.sources if r["entity_id"]=="binary_sensor.unknown")
        self.assertIsNone(unknown["after"]);self.assertIsNone(unknown["state"])
        with self.assertRaises(ValueError):
            resolve_time_policy(self.sources,dict(baseline,phases=[ref(unknown,"nacht")]))
        dated=next(r for r in self.sources if r["entity_id"]=="input_datetime.dated")
        self.assertIsNone(dated["value"])
        self.raw["states"][0]["attributes"]["restored"]=True
        with self.assertRaises(ValueError):
            resolve_time_policy(time_sources(self.raw),baseline)
        baseline["phases"][0]["revision"]="f"*64
        with self.assertRaises(ValueError):resolve_time_policy(self.sources,baseline)

    def test_absolute_exception_intersects_shift_without_moving_quiet_boundaries(self):
        by={r["entity_id"]:r for r in self.sources}
        base={"phases":[{"phase":"nacht","after":ref(by["input_datetime.start"]),
            "before":ref(by["input_datetime.stop"])}],"zone":{"mode":"inherit"},
            "module":{"mode":"shift","base":"house","minutes":120}}
        for allowed,expected in ((("05:00","07:00"),("05:00:00","07:00:00")),
                                 (("23:30","01:00"),("00:00:00","01:00:00"))):
            draft=dict(base,exception={"after":allowed[0],"before":allowed[1]})
            before=deepcopy(draft)
            result=resolve_time_policy(self.sources,draft)
            self.assertEqual([(r["after"],r["before"]) for r in result["effective"]],[expected])
            self.assertEqual(result["shift_minutes"],120)
            self.assertTrue(result["exception_applied"])
            self.assertFalse(result["write_supported"])
            self.assertEqual(draft,before)
        # Both repeated and skipped local minutes retain the same absolute boundary.
        for day,mark in (("2027-03-28","nonexistent"),("2027-10-31","repeated")):
            draft=dict(base,sample_date=day,exception={"after":"02:15","before":"03:45"})
            result=resolve_time_policy(self.sources,draft,timezone_name="Europe/Berlin")
            self.assertEqual([(r["after"],r["before"]) for r in result["effective"]],[("02:15:00","03:45:00")])
            self.assertEqual({x["kind"] for x in result["issues"]["dst"]},{mark})
            self.assertFalse(result["write_supported"])


class Transport(TestCase):
    def setUp(self):
        self.case=stock.AppAccess();self.case.setUp();self.addCleanup(self.case.doCleanups)
        from tests.new_domain.check_ha_bundle import program_case
        program_case(self.case)
        self.raw=inventory(self.case.client.home)
        self.snap=self.case.request("/snapshot")
        assert self.snap["status"]=="supplied",self.snap
        self.sources=self.snap["rows"]["time_sources"]
        zone,tag=next(iter(self.case.app.layouts[USER].allowed))
        self.body=dict(mode="time-policy",ref=self.snap["layout_ref"],zone_id=zone,
            label_id=tag,module="mood",draft=plan(self.sources,True))
        self.before=deepcopy(self.case.client.rules)

    def test_actual_ingress_route_shared_across_modules_is_read_only(self):
        for module in ("presence","light","lux","time","mood","climate","soundcloud","heating","plan"):
            result=self.case.request("/zone-services",dict(self.body,module=module))
            self.assertEqual(result["status"],"time_policy",result)
            self.assertEqual(result["module"],module)
            self.assertFalse(result["write_supported"])
            self.assertTrue(result["issues"]["overlap"])
        self.assertNotIn(USER,self.case.app.plans)
        self.assertEqual(self.case.client.writes,[])
        self.assertEqual(self.case.client.rules,self.before)

    def test_changed_source_and_lost_owner_fail_without_action(self):
        row=next(s for s in self.raw["states"] if s["entity_id"]=="binary_sensor.first")
        row["attributes"]["before"]="2027-01-02T05:30:00+01:00"
        reply=self.case.request("/zone-services",self.body)
        self.assertEqual(reply["status"],"time_policy_invalid",reply)
        self.assertEqual(reply["reason"],"source_changed")
        self.case.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        self.assertNotEqual(self.case.request("/zone-services",self.body)["status"],"time_policy")
        snap=self.case.request("/snapshot")
        self.assertNotIn("time_sources",snap["rows"])
        self.assertEqual(self.case.client.writes,[])

    def test_literal_existing_time_paths_remain_separate_and_actual_timezone_from_ha(self):
        from ha_gateway import Link
        rule=self.case.client.rules["automation.evening"]
        rule["conditions"]=[{"condition":"time","after":"22:00:00","before":"06:00:00"}]
        rule["actions"]=[{"choose":[{"conditions":[{"condition":"state","entity_id":"binary_sensor.extra","state":"off"}],
                       "sequence":[{"action":"scene.turn_on","target":{"entity_id":"scene.evening"}}]}]}]
        before=deepcopy(rule)
        snap=self.case.request("/snapshot")
        paths=[r for r in snap["rows"]["native_time_rules"] if r["rule_id"]=="automation.evening"]
        self.assertEqual(len(paths),1)
        self.assertEqual([x["path"] for x in paths[0]["paths"]],
            ["conditions/0","actions/0/choose/0/conditions/0"])
        self.assertEqual(paths[0]["paths"][0]["bounds"]["after"],{"clock":"22:00:00"})
        self.assertEqual(paths[0]["paths"][1]["kind"],"tod-condition")
        self.assertEqual(paths[0]["paths"][1]["state"],"off")
        self.assertEqual(paths[0]["status"],"snapshot")
        self.body["ref"]=snap["layout_ref"]
        by={r["entity_id"]:r for r in snap["rows"]["time_sources"]}
        self.body["draft"]=dict(phases=[dict(phase="nacht",after=ref(by["input_datetime.early"]),
            before=ref(by["input_datetime.late"]))],zone={"mode":"inherit"},module={"mode":"inherit"},sample_date="2027-03-28")
        prior=Link.ask
        def ask(link,kind,**args):
            if kind=="get_config":return {"time_zone":"Europe/Berlin"}
            return prior(link,kind,**args)
        with patch.object(Link,"ask",ask):
            result=self.case.request("/zone-services",self.body)
        self.assertEqual(result["status"],"time_policy")
        self.assertEqual(result["timezone"],"Europe/Berlin")
        self.assertEqual({x["kind"] for x in result["issues"]["dst"]},{"nonexistent"})
        self.assertEqual(result["native_rule_evidence"],paths)
        self.assertEqual(rule,before)
        self.assertEqual(self.case.client.writes,[])

class ReportedIntervalNominalSpan(TestCase):
    def test_multi_day_interval_is_not_a_daily_window(self):
        raw=inventory(dict(entities=[],states=[],areas=[],devices=[]))
        row=next(s for s in raw["states"] if s["entity_id"]=="binary_sensor.second")
        row["attributes"]["before"]="2027-01-03T09:00:00+01:00"
        sources=time_sources(raw)
        native=next(r for r in sources if r["entity_id"]=="binary_sensor.second")
        self.assertIsNone(native["after"])
        with self.assertRaises(ValueError):resolve_time_policy(sources,plan(sources))

class ClimateProfile(TestCase):
    def setUp(self):
        from tests.test_alpha200_thermostat_setpoint import ThermostatSetpoint
        self.t=ThermostatSetpoint();self.t.setUp();self.addCleanup(self.t.doCleanups)
        rule_id='automation.evening'
        self.t.case.add_member(rule_id,'e','on',dict(id='fiction_rule',friendly_name='Fiction rule'))
        self.call=self.t.call; self.client=self.t.client; self.raw=inventory(self.client.home)
        self.raw['areas'][0]['labels']=['Flur']
        self.client.rules[rule_id]=dict(id='fiction_rule',alias='Test automation',triggers=[dict(trigger='time',at='06:30:00')],conditions=[],actions=[])
        self.eid=self.t.eid
        self.old=deepcopy(self.client.rules["automation.evening"])
        self.addCleanup(lambda:self.assertEqual(self.client.writes,[]))
        self.refresh()

    def refresh(self):
        snap=self.call('/snapshot');self.assertEqual(snap['status'],'supplied')
        self.assertNotIn('_native_climate_rules',snap['rows'])
        selection=dict(self.t.selection,ref=snap['layout_ref'])
        self.profile={k:selection[k] for k in ('member_id','entity_id')}
        self.profile.update(unit='°C',targets=dict(nacht=18,morgen=21,tag=20,abend=22))
        self.body=dict(mode='time-policy',module='climate',draft=plan(snap['rows']['time_sources'],True),
              **{k:selection[k] for k in ('ref','zone_id','label_id')},temperature_profile=self.profile)

    def preview(self):
        p=self.call('/zone-services',self.body);self.assertEqual(p['status'],'time_policy',p)
        self.assertFalse(p['write_supported']);self.assertNotIn('ticket',p)
        r=p['temperature_profile'];self.assertFalse(r['persistent']);self.assertFalse(r['write_supported']);self.assertTrue(r['hypothetical'])
        self.assertFalse(r['native_evidence']['all_writers_proven']);return r

    def test_conflict_gap_protection_and_manual_separate_absolute(self):
        self.body['draft']['module']=dict(mode='shift',base='house',minutes=120)
        self.profile.update(manual=dict(after='08:30',before='13:00',temperature=23),
                            protection=dict(after='23:00',before='01:30'))
        r=self.preview();tl=r['timeline']
        at=lambda h,m=0:next(x for x in tl if x['start_second']<=h*3600+m*60<x['end_second'])
        self.assertEqual(at(0)['profile_target'],22)
        self.assertTrue(at(0)['protected']);self.assertIsNone(at(0)['hypothetical_target'])
        self.assertEqual(at(1,30)['hypothetical_target'],22)
        self.assertEqual(at(8,30)['manual_target'],23)
        self.assertEqual(at(8,30)['profile_target'],21)
        self.assertIsNone(at(13)['manual_target'])
        self.assertEqual(at(13,30)['base_status'],'overlap')
        self.assertIsNone(at(13,30)['hypothetical_target'])
        self.assertEqual(at(15)['hypothetical_target'],20)
        self.assertEqual(self.t.attrs['temperature'],21);self.assertEqual(self.t.attrs['current_temperature'],17.8)
        self.assertEqual(self.client.rules['automation.evening'],self.old)
        self.assertEqual(sum(s['end_second']-s['start_second'] for s in tl),86400)
        self.assertFalse(r['native_evidence']['direct'])
        self.body['draft']['phases']=self.body['draft']['phases'][:1]
        self.profile['targets']={'nacht':18};self.profile.pop('manual');self.profile.pop('protection')
        self.assertIn('gap',{s['base_status'] for s in self.preview()['timeline']})

    def test_zero_rounding_group_foreign_role_stale_no_preview(self):
        base=deepcopy(self.body)
        for v in (True,4.5,30.5,21.25,'21',None):
            self.body=deepcopy(base);self.body['temperature_profile']['targets']['tag']=v
            self.assertEqual(self.call('/zone-services',self.body)['status'],'time_policy_invalid')
        for k,v in (('unit','°F'),('entity_id','climate.foreign'),('member_id','registry:'+'a'*32)):
            self.body=deepcopy(base);self.body['temperature_profile'][k]=v
            self.assertEqual(self.call('/zone-services',self.body)['status'],'target_changed')
        self.body=deepcopy(base);self.body['module']='light'
        self.assertEqual(self.call('/zone-services',self.body)['status'],'invalid_request')
        self.body=deepcopy(base)
        self.t.attrs['temperature']=21.5
        self.assertEqual(self.call('/zone-services',self.body)['status'],'target_changed')
        self.t.attrs['temperature']=21
        self.t.attrs['is_group']=True
        self.assertEqual(self.call('/zone-services',self.body)['status'],'target_changed')

    def test_simple_native_literal_time_command_evidence_not_daily_ownership(self):
        rule=self.client.rules['automation.evening']
        rule['triggers']=[dict(trigger='time',at=['06:30:00','input_datetime.start'])]
        rule.pop('trigger',None)
        rule['conditions']=[];rule.pop('condition',None)
        rule['actions']=[dict(action='climate.set_temperature',target=dict(entity_id=self.eid),data=dict(temperature=22.5))]
        rule.pop('action',None);before=deepcopy(rule)
        self.refresh();r=self.preview()['native_evidence'];self.assertFalse(r['all_writers_proven'])
        self.assertEqual(r['direct'][0]['rule_id'],'automation.evening')
        self.assertEqual(r['direct'][0]['status'],'literal_time_command')
        self.assertEqual(r['direct'][0]['commands'][0],dict(at=dict(clock='06:30:00'),temperature=22.5))
        self.assertEqual(r['direct'][0]['commands'][1]['at']['entity_id'],'input_datetime.start')
        self.assertEqual(self.client.rules['automation.evening'],before)
        # An unknown branch remains an original-only literal reference.
        rule['conditions']=[dict(condition='template',value_template='{{ true }}')]
        self.refresh();r=self.preview()['native_evidence'];self.assertEqual(r['direct'][0]['status'],'literal_reference')
        self.assertFalse(r['direct'][0]['commands'])

    def test_dst_nominal_hand_and_protection_boundaries_no_native_schedule(self):
        from ha_gateway import Link
        prior=Link.ask
        def ask(link,kind,**args):
            if kind=='get_config':return dict(time_zone='Europe/Berlin')
            return prior(link,kind,**args)
        self.profile.update(manual=dict(after='02:15',before='03:30',temperature=21.5),protection=dict(after='01:30',before='02:45'))
        for day,want in [('2027-03-28','nonexistent'),('2027-10-31','repeated')]:
            self.body['draft']['sample_date']=day
            with patch.object(Link,'ask',ask):r=self.preview()
            self.assertEqual(r['nominal_day_seconds'],86400)
            self.assertEqual({(d['window'],d['bound'],d['kind']) for d in r['absolute_dst']},{('manual','after',want),('protection','before',want)})
        self.assertEqual(self.t.attrs['temperature'],21)

    def test_no_owner_no_service_and_extra_write_fields_never_ticket(self):
        saved=deepcopy(self.body)
        self.body['temperature_profile']['execute']=True
        self.assertEqual(self.call('/zone-services',self.body)['status'],'time_policy_invalid')
        self.body=saved
        self.client.services['climate']['set_temperature']['fields']={}
        self.assertEqual(self.call('/zone-services',self.body)['status'],'unlisted')
        self.client.services['climate']['set_temperature']['fields']={'temperature':{}}
        self.client.users[0].update(is_owner=False,group_ids=['system-admin'])
        self.assertNotEqual(self.call('/zone-services',self.body)['status'],'time_policy')
        self.assertEqual(self.client.writes,[])
    def test_device_inspection_without_inventing_a_house_phase(self):
        self.body['draft']['phases']=[];self.profile['targets']={}
        p=self.preview();self.assertEqual(len(p['timeline']),1)
        self.assertEqual(p['timeline'][0]['base_status'],'gap');self.assertIsNone(p['timeline'][0]['hypothetical_target'])
        self.profile['manual']=dict(after='00:15',before='01:00',temperature=21.5)
        self.assertEqual(self.call('/zone-services',self.body)['status'],'time_policy_invalid')
        self.profile.pop('manual');self.profile['targets']={'nacht':20}
        self.assertEqual(self.call('/zone-services',self.body)['status'],'time_policy_invalid')
        self.body.pop('temperature_profile')
        self.assertEqual(self.call('/zone-services',self.body)['status'],'time_policy_invalid')
