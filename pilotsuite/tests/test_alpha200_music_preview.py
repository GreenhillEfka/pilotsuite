"""Synthetic native catalog/plan through existing zone snapshot; no playback."""
from copy import deepcopy
import unittest
from datetime import datetime, UTC, timedelta
from unittest.mock import patch
import ha_gateway as g
import ha_user_data as ha
from tests.new_domain import test_app_access as stock

C='script.controller'; P='binary_sensor.music_motion'; B='input_boolean.music_gate'
R='automation.music'; M='media_player.local'; Q='media_player.other'; U='media_player.unclassified'
A='sensor.catalog'; N='sensor.plans'; ROOM='fixture_room'; TAG='Flur'


def fixture():
    c=stock.Client()
    c.home['labels'].append({'label_id':'sound_cloud','name':'SoundCloud'})
    def add(eid, platform, tags, state, attrs):
        rid=str(800+len(c.home['entities'])).zfill(32)
        c.home['entities'].append(dict(entity_id=eid,platform=platform,labels=tags,id=rid,
                                       disabled_by=None,hidden_by=None,modified_at='2026-01-02T00:00:00Z',unique_id=rid,
                                       config_entry_id='synthetic-sonos' if platform=='sonos' else None))
        c.home['states'].append(dict(entity_id=eid,state=state,attributes=attrs,last_updated='2026-01-02T03:04:05Z',last_reported=datetime.now(UTC).isoformat()))
        return 'registry:'+rid
    add(C,'script',['sound_cloud'],'off',{})
    add(P,'test',[TAG],'on',{'device_class':'motion'})
    add(B,'input_boolean',[TAG],'on',{})
    add(R,'automation',[TAG],'on',{'id':'music-fixture'})
    player=add(M,'sonos',[TAG,'sound_cloud'],'playing',{'supported_features':4,'group_members':[M]})
    add(Q,'sonos',['sound_cloud'],'playing',{'supported_features':4,'group_members':[Q]})
    add(U,'sonos',[TAG],'idle',{})
    add(A,'sonos',['sound_cloud'],'5',{'items':{'FV:1/1':'Twin','FV:1/2':'Twin','FV:1/3':'https://example.invalid/stream','FV:1/4':'//private/path','FV:1/5':'spotify:track:opaque'}})
    plan=dict(op='favorite',reason='private note',coordinator=M,favorite='FV:1/2',unavailable=[])
    off=dict(plan,op='release',coordinator=Q,favorite='')
    add(N,'template',['sound_cloud'],'Plan',{'plaene':{ROOM:{'ein':plan,'aus':off}}})
    c.rules[R]=dict(id='music-fixture',trigger={'platform':'state','entity_id':P,'from':'off','to':'on'},
        condition={'condition':'time','after':'07:00:00','before':'22:00:00'},
        action={'service':C,'data':{'raum':ROOM,'aktion':'ein','automatik_prasenz':P,'automatik_freigabe':B}})
    return c,player


def snapshot(client):
    with patch.object(g,'connect',return_value=client),g.channel('synthetic') as link:
        return g.zone_programs(link,'habitus_zone',reuse=True)


def raw_state(c,eid):return next(r for r in c.home['states'] if r['entity_id']==eid)
def raw_row(c,eid):return next(r for r in c.home['entities'] if r['entity_id']==eid)


class MusicPreview(unittest.TestCase):
    def test_exact_native_snapshot_and_no_new_requests(self):
        c,player=fixture();rows=snapshot(c)
        music=rows['programs'][R]['music_preview']; catalog=rows['music_catalog']
        self.assertEqual(len(catalog['choices']),2)
        self.assertEqual(catalog['omitted'],3)
        self.assertEqual([x['title'] for x in catalog['choices']],['Twin','Twin'])
        self.assertNotEqual(catalog['choices'][0]['key'],catalog['choices'][1]['key'])
        self.assertEqual(music['catalog'],catalog['revision'])
        self.assertEqual(music['players'],[player])
        self.assertEqual(music['plans']['ein']['favorite'],catalog['choices'][1]['key'])
        self.assertEqual(music['plans']['ein']['coordinator'],player)
        self.assertTrue(music['plans']['aus']['coordinator_open'])
        self.assertIsNone(music['plans']['aus']['coordinator'])
        for forbidden in ('FV:1/','https://','//private/path','spotify:track:opaque','private note',ROOM,C,Q,A,N):
            self.assertNotIn(forbidden,str((music,catalog)))
        for eid in (C,A,N,Q): self.assertNotIn(eid,{x['entity_id'] for x in rows['entities']})
        before=[x['type'] for x in c.commands]
        baseline,_=fixture(); raw_state(baseline,N)['attributes']={}
        after=snapshot(baseline)
        self.assertNotIn('music_catalog',after)
        self.assertEqual(before,[x['type'] for x in baseline.commands]); self.assertEqual(c.writes,[])
        self.assertEqual(baseline.writes,[])

    def test_no_guessing_from_foreign_missing_or_ambiguous_inputs(self):
        for alter in (
            lambda c:raw_row(c,N).update(labels=[]),
            lambda c:raw_row(c,A).update(hidden_by='user'),
            lambda c:raw_state(c,A).update(state='unknown'),
            lambda c:raw_state(c,A)['attributes'].update(restored=True),
            lambda c:raw_state(c,A).update(state='400'),
            lambda c:raw_state(c,A).update(last_reported=(datetime.now(UTC)-timedelta(days=2)).isoformat()),
            lambda c:raw_state(c,N).update(last_reported=(datetime.now(UTC)+timedelta(days=1)).isoformat()),
            lambda c:raw_state(c,N).update(last_reported=datetime.now().isoformat()),
            lambda c:raw_row(c,A).update(config_entry_id=None),
            lambda c:raw_state(c,N)['attributes'].update(plaene={'other':raw_state(c,N)['attributes']['plaene'][ROOM]}),
            lambda c:c.rules[R]['action']['data'].update(raum='other'),
            lambda c:c.rules[R]['action']['data'].update(automatik_freigabe='input_boolean.foreign'),
            lambda c:c.rules[R].update(action=[c.rules[R]['action'],dict(c.rules[R]['action'],data=dict(c.rules[R]['action']['data'],raum='other'))]),
            lambda c:raw_row(c,C).update(labels=[]),
            lambda c:raw_state(c,N)['attributes']['plaene'][ROOM]['ein'].update(extra='unrecognized'),
            lambda c:(c.home['entities'].append(dict(raw_row(c,N),entity_id='sensor.duplicate',id='f'*32)),c.home['states'].append(dict(raw_state(c,N),entity_id='sensor.duplicate'))),
        ):
            with self.subTest(alter=alter):
                c,_=fixture();alter(c);rows=snapshot(c)
                self.assertNotIn('music_catalog',rows);self.assertNotIn('music_preview',rows['programs'][R]);self.assertEqual(c.writes,[])

    def test_ambiguous_stale_catalogue_and_invalid_data_do_not_choose_a_fallback(self):
        c,_=fixture()
        r=dict(raw_row(c,A),entity_id="sensor.other_catalog",id="f"*32,unique_id="other_catalog")
        st=dict(raw_state(c,A),entity_id="sensor.other_catalog",
                last_reported=(datetime.now(UTC)-timedelta(days=2)).isoformat())
        c.home["entities"].append(r);c.home["states"].append(st)
        rows=snapshot(c)
        self.assertNotIn("music_catalog",rows)
        raw=c.home
        raw["entities"].pop();raw["states"].pop()
        raw_state(c,A)["attributes"]["items"]["FV:1/5"]=float("nan")
        self.assertIsNone(g._music_snapshot(raw,ha.narrow(raw,"habitus_zone")))

    def test_native_favorite_not_in_catalog_stays_open(self):
        c,_=fixture();raw_state(c,N)['attributes']['plaene'][ROOM]['ein']['favorite']='FV:999/999'
        rows=snapshot(c); p=rows['programs'][R]['music_preview']['plans']['ein']
        self.assertIsNone(p['favorite']);self.assertTrue(p['favorite_open']);self.assertNotIn('FV:999/999',str(p))

    def test_changed_catalog_or_identity_expires_same_read(self):
        c,_=fixture();raw=c.home;view=ha.narrow(raw,'habitus_zone');initial=g._music_snapshot(raw,view)
        for alter in (lambda r:(next(x for x in r['states'] if x['entity_id']==A)['attributes']['items'].update({'FV:1/6':'New'}),next(x for x in r['states'] if x['entity_id']==A).update(state='6')),
                      lambda r:next(x for x in r['entities'] if x['entity_id']==N).update(modified_at='2030-01-01')):
            newer=deepcopy(raw);alter(newer)
            self.assertIsNone(g._music_configuration(initial,g._music_snapshot(newer,ha.narrow(newer,'habitus_zone'))))
        self.assertIsNotNone(g._music_configuration(initial,initial))

    def test_foreign_sonos_config_entry_not_a_local_choice(self):
        c,_=fixture();raw_row(c,M)['config_entry_id']='other-entry';rows=snapshot(c)
        m=rows['programs'][R]['music_preview'];self.assertEqual(m['players'],[])
        self.assertIsNone(m['plans']['ein']['coordinator']);self.assertTrue(m['plans']['ein']['coordinator_open'])
        self.assertEqual(c.writes,[])

class ChoiceCheck(unittest.TestCase):
    def setUp(self):
        self.case=stock.AppAccess()
        self.case.setUp()
        self.addCleanup(self.case.doCleanups)
        c,self.player=fixture()
        self.case.client.home=c.home
        self.case.client.rules=c.rules
        self.client=self.case.client

    def choice(self):
        snap=self.case.request("/snapshot")
        p=snap["rows"]["programs"][R]
        catalog=snap["rows"]["music_catalog"]
        pair=next(p for p in self.case.app.layouts[stock.USER].allowed if p[1]==TAG)
        return dict(mode="music-choice",ref=snap["layout_ref"],zone_id=pair[0],label_id=pair[1],
           rule=R,member_id="registry:"+raw_row(self.client,R)["id"],revision=p["revision"],
           binding=p["music_preview"]["binding"],catalog=catalog["revision"],
           favorite=catalog["choices"][0]["key"],player=self.player)

    def verify(self,request):
        out=self.case.request("/zone-services",request)
        self.assertEqual(self.client.writes,[])
        return out

    def test_last_moment_disconnect_withdraws_house_music_and_stale_editor(self):
        app = self.case.app
        with g.channel("synthetic") as link:
            app.events.subscribe(link)
        earlier = self.choice()
        original = app.styx.public

        def disconnect():
            value = original()
            app.events.lost()
            return value

        with patch.object(app.styx, "public", side_effect=disconnect):
            snapshot = self.case.request("/snapshot", extra={"X-PilotSuite-Window": "b"*32})
        self.assertEqual(snapshot["status"], "supplied")
        self.assertFalse(snapshot["events"]["connected"])
        self.assertTrue(snapshot["events"]["gap"])
        self.assertNotIn("effect_epoch", snapshot["events"])
        self.assertFalse(snapshot.get("active_effects"))
        for key in ("music_catalog", "house_context", "house_weather", "time_sources",
                    "native_time_rules", "reference_roles"):
            self.assertNotIn(key, snapshot["rows"])
        self.assertNotIn("music_preview", snapshot["rows"]["programs"][R])
        self.assertNotIn("view_keys", snapshot)
        self.assertNotIn("draft_scope", snapshot)
        self.assertNotIn(stock.USER, app.layouts)
        self.assertNotEqual(self.verify(earlier)["status"], "music_choice")
        with g.channel("synthetic") as link:
            app.events.subscribe(link)
        self.assertEqual(self.verify(self.choice())["status"], "music_choice")
        self.assertEqual(self.client.writes, [])

    def test_exact_choice_is_read_back_not_a_ticket_or_binding(self):
        request=self.choice()
        before=deepcopy(self.client.rules)
        out=self.verify(request)
        self.assertEqual(out["status"],"music_choice",out)
        self.assertEqual(out["native_binding"],"unresolved")
        self.assertEqual(out["player_household_binding"],"unresolved")
        self.assertEqual(out["effect"],"none")
        self.assertFalse(out["write_supported"])
        self.assertNotIn("ticket",out)
        self.assertEqual(out["favorite"],request["favorite"])
        self.assertEqual(out["player"],request["player"])
        self.assertNotEqual(out["favorite"],out["plan"]["favorite"])
        self.assertEqual(before,self.client.rules)

    def test_exact_changed_id_candidates_revision_and_role_reject(self):
        variants=[
            lambda r:r.update(player="registry:"+"f"*32),
            lambda r:r.update(favorite="f"*64),
            lambda r:r.update(label_id="foreign"),
            lambda r:r.update(member_id="registry:"+"f"*32),
            lambda r:r.update(binding="f"*64),
            lambda r:r.update(revision="f"*64),
        ]
        for change in variants:
            req=self.choice();change(req)
            self.assertNotEqual(self.verify(req)["status"],"music_choice")
        current=deepcopy(self.client.home); rules=deepcopy(self.client.rules)
        mutations=[
            lambda:raw_row(self.client,M).update(unique_id="other"),
            lambda:raw_row(self.client,C).update(modified_at="2031-02-01"),
            lambda:raw_row(self.client,B).update(unique_id="other"),
            lambda:raw_state(self.client,M).update(state="unavailable"),
            lambda:raw_state(self.client,A)["attributes"]["items"].update({"FV:1/1":"Renamed"}),
            lambda:self.client.rules[R]["condition"].update(after="08:00:00"),
        ]
        for change in mutations:
            self.client.home=deepcopy(current);self.client.rules=deepcopy(rules)
            req=self.choice();change()
            out=self.verify(req)
            self.assertNotEqual(out["status"],"music_choice",out)

    def test_fresh_plan_change_is_read_as_report_not_action(self):
        req=self.choice()
        raw_state(self.client,N)["attributes"]["plaene"][ROOM]["ein"]["op"]="blocked"
        out=self.verify(req)
        self.assertEqual(out["status"],"music_choice")
        self.assertEqual(out["plan"]["operation"],"blocked")
        self.assertEqual(out["native_binding"],"unresolved")
        self.assertEqual(out["player_household_binding"],"unresolved")

    def test_owner_permission_is_exclusive_before_and_after(self):
        req=self.choice()
        self.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        self.assertNotEqual(self.verify(req)["status"],"music_choice")
        rows=self.case.request("/snapshot")["rows"]
        self.assertNotIn("music_catalog",rows)
        self.assertFalse(any("music_preview" in p for p in rows["programs"].values()))
        self.client.users[0].update(is_owner=True,group_ids=[])
        req=self.choice()
        original=g.zone_programs
        def revoke(*args,**kwargs):
            result=original(*args,**kwargs)
            self.client.users[0].update(is_owner=False,group_ids=["system-admin"])
            return result
        with patch.object(g,"zone_programs",side_effect=revoke):
            self.assertNotEqual(self.verify(req)["status"],"music_choice")

    def test_stale_reader_and_foreign_extra_field(self):
        req=self.choice()
        self.choice()
        self.assertNotEqual(self.verify(req)["status"],"music_choice")
        self.assertNotEqual(self.verify(dict(self.choice(),action="play_media"))["status"],"music_choice")


class MidnightMusicTime(unittest.TestCase):
    def test_daily_preview_does_not_change_native_weekday_or_trigger(self):
        from datetime import date,time
        from zoneinfo import ZoneInfo
        from tests.test_alpha200_time_policy import inventory,plan
        from ha_time_policy import time_sources,resolve_time_policy
        sources=time_sources(inventory(dict(entities=[],states=[],areas=[],devices=[])))
        t=plan(sources)
        # One daily house boundary at 00:15, independent module shifts.
        # sample_date is a DST check day, not the date of the shifted event.
        t.update(sample_date="2027-01-04",house_bounds={"morgen":{"after":"00:15","before":"09:00"}})
        def shift(n):
            draft=dict(t,module={"mode":"shift","base":"house","minutes":n})
            result=resolve_time_policy(sources,draft,timezone_name="Europe/Berlin")
            self.assertFalse(result["write_supported"])
            return next(x for x in result["effective"] if x["phase"]=="morgen")
        self.assertEqual(shift(-30)["after"],"23:45:00")
        self.assertEqual(shift(45)["after"],"01:00:00")
        tz=ZoneInfo("Europe/Berlin")
        monday=datetime.combine(date(2027,1,4),time(0,15),tz)
        light=monday+timedelta(minutes=-30)
        music=monday+timedelta(minutes=45)
        fixed=datetime.combine(monday.date(),time(7,30),tz)
        self.assertEqual(light.isoformat(),"2027-01-03T23:45:00+01:00")
        self.assertEqual(music.isoformat(),"2027-01-04T01:00:00+01:00")
        self.assertEqual(fixed.isoformat(),"2027-01-04T07:30:00+01:00")
        # A local Monday gate does not become Sunday because the phase source
        # had Monday's date. UTC still reports Sunday at the native 00:15.
        self.assertEqual(monday.weekday(),0)
        self.assertEqual(monday.astimezone(UTC).weekday(),6)
        self.assertNotEqual(light.astimezone(tz).weekday(),0)
        self.assertEqual(music.astimezone(tz).weekday(),0)
        c,_=fixture()
        c.rules[R]["trigger"]=[c.rules[R]["trigger"],{"trigger":"time","at":"07:30:00"}]
        c.rules[R]["condition"]={"condition":"time","after":"00:30:00","before":"07:00:00","weekday":["mon"]}
        before=deepcopy(c.rules)
        rows=snapshot(c)
        r=next(r for r in rows["native_time_rules"] if r["rule_id"]==R)
        self.assertTrue(any(x.get("weekdays_restricted") for x in r["paths"]))
        self.assertTrue(any(x.get("times")==[{"clock":"07:30:00"}] for x in r["paths"]))
        self.assertEqual(c.rules,before)
        self.assertEqual(c.writes,[])

class FavoriteHelperOriginal(unittest.TestCase):
    choice=ChoiceCheck.choice
    def setUp(self):
        ChoiceCheck.setUp(self)
        self.central="input_select.native_default"
        self.local="input_select.native_room"
        self.saved="input_text.native_memory"
        self.saver="automation.native_saver"
        def add(eid,state,attrs,labels):
            i=str(940+len(self.client.home["entities"])).zfill(32)
            self.client.home["entities"].append(dict(id=i,entity_id=eid,platform=eid.split('.')[0],
               unique_id=i,labels=labels,hidden_by=None,disabled_by=None))
            self.client.home["states"].append(dict(entity_id=eid,state=state,attributes=attrs,last_reported=datetime.now(UTC).isoformat()))
            return "registry:"+i
        self.central_member=add(self.central,"Twin · FV:1/1",{"options":["Bitte auswählen","Twin · FV:1/1","Twin · FV:1/2"]},["sound_cloud"])
        self.local_member=add(self.local,"Zentrale Vorauswahl",{"options":["Zentrale Vorauswahl","Twin · FV:1/1","Twin · FV:1/2"]},["sound_cloud"])
        add(self.saved,'{"central":"FV:1/1","room":""}',{},["sound_cloud"])
        add(self.saver,"on",{"id":"native_saver"},["sound_cloud"])
        self.client.rules[self.saver]=dict(id="native_saver",alias="Save",description="Direct",mode="queued",max=8,
            triggers=[dict(trigger="state",entity_id=self.central,id="central"),dict(trigger="state",entity_id=self.local,id="room")],
            conditions=[dict(condition="template",value_template="{{ trigger.from_state is not none and trigger.to_state is not none and trigger.from_state.state != trigger.to_state.state and trigger.to_state.context.user_id is not none and trigger.to_state.context.parent_id is none }}")],
            actions=[dict(variables={"saved":"{{ states('"+self.saved+"') | from_json({}) }}","selected":"{{ trigger.to_state.state.rsplit(' · ',1)[-1] }}"}),
                     dict(action="input_text.set_value",target={"entity_id":self.saved},data={"value":"{{ dict(saved, **{trigger.id: selected if selected.startswith('FV:') else ''}) | to_json }}"})])

    def setup_review(self):
        req=self.choice()
        req.pop("favorite");req.pop("player")
        req["mode"]="music-helpers"
        return req

    def read_review(self,req):
        return self.case.request("/zone-services",req)

    def invoke_original(self,req,reply,eid=None,member=None):
        return self.case.request("/original",dict(ref=req["ref"],entity_id=eid or self.local,
                 member_id=member or self.local_member,music_helper=dict(req,review=reply["review"])))

    def test_external_native_select_original_then_readback_without_app_action(self):
        req=self.setup_review()
        reply=self.read_review(req)
        self.assertEqual(reply["status"],"music_helpers",reply)
        self.assertEqual(reply["mapping"],"unresolved")
        self.assertTrue(reply["native_user_required"])
        self.assertFalse(reply["write_supported"])
        current={r["entity_id"]:r for r in reply["candidates"]}
        self.assertEqual(current[self.central]["option_role"],"default-option")
        self.assertEqual(current[self.local]["option_role"],"inherit-option")
        self.assertEqual(current[self.local]["current"]["kind"],"inherit")
        self.assertEqual(current[self.local]["remembered"]["kind"],"empty")
        self.assertTrue(current[self.local]["agrees"])
        self.assertFalse(current[self.local]["zone_label"])
        # Not a zone member, and cannot be used in the ordinary Original or
        # direct-command scope. The special native read-only proof is needed.
        base=dict(ref=req["ref"],entity_id=self.local,member_id=self.local_member,
                  zone_id=req["zone_id"],label_id=req["label_id"])
        self.assertNotEqual(self.case.request("/original",base)["status"],"verified")
        self.assertEqual(self.invoke_original(req,reply),dict(status="verified",entity_id=self.local))
        self.assertEqual(self.invoke_original(req,reply,self.central,self.central_member),dict(status="verified",entity_id=self.central))
        self.assertNotIn("FV:1/",str(reply))
        # Simulate the original HA session changing only select, then native
        # saver setting text. No app call_service and no implied restart.
        raw_state(self.client,self.local)["state"]="Twin · FV:1/2"
        read=self.read_review(req)
        r=next(r for r in read["candidates"] if r["entity_id"]==self.local)
        self.assertFalse(r["agrees"])
        raw_state(self.client,self.saved)["state"]='{"central":"FV:1/1","room":"FV:1/2"}'
        read=self.read_review(req)
        r=next(r for r in read["candidates"] if r["entity_id"]==self.local)
        self.assertTrue(r["agrees"]);self.assertEqual(r["current"],r["remembered"])
        self.assertEqual(r["current"]["kind"],"favorite")
        self.assertFalse(self.client.writes)

    def test_missing_memory_key_is_not_a_bad_inheritance(self):
        raw_state(self.client,self.saved)["state"]='{"central":"FV:1/1"}'
        req=self.setup_review();reply=self.read_review(req)
        self.assertEqual(reply["status"],"music_helpers")
        row=next(r for r in reply["candidates"] if r["entity_id"]==self.local)
        self.assertEqual(row["current"]["kind"],"inherit")
        self.assertEqual(row["remembered"]["kind"],"not_saved")
        self.assertFalse(row["agrees"])
        self.assertEqual(self.invoke_original(req,reply)["status"],"verified")
        self.assertFalse(self.client.writes)

    def test_original_rejects_stale_options_and_forged_target(self):
        req=self.setup_review();reply=self.read_review(req)
        self.assertNotEqual(self.invoke_original(req,reply,self.central,self.local_member)["status"],"verified")
        raw_state(self.client,self.local)["attributes"]["options"].append("Other")
        self.assertNotEqual(self.invoke_original(req,reply)["status"],"verified")
        self.assertFalse(self.client.writes)

    def test_no_proven_saver_no_native_original(self):
        req=self.setup_review();reply=self.read_review(req)
        self.client.rules[self.saver]["conditions"][0]["value_template"]="{{ true }}"
        self.assertNotEqual(self.invoke_original(req,reply)["status"],"verified")
        self.assertNotEqual(self.read_review(req)["status"],"music_helpers")
        self.assertFalse(self.client.writes)

    def test_lost_owner_and_bad_catalog_block(self):
        req=self.setup_review();reply=self.read_review(req)
        self.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        self.assertNotEqual(self.invoke_original(req,reply)["status"],"verified")
        self.assertNotEqual(self.read_review(req)["status"],"music_helpers")
        self.client.users[0].update(is_owner=True,group_ids=[])
        raw_state(self.client,A)["attributes"]["items"]["FV:1/1"]="Changed"
        self.assertNotEqual(self.read_review(req)["status"],"music_helpers")
        self.assertFalse(self.client.writes)


class MusicHouseholdBoundary(unittest.TestCase):
    choice=ChoiceCheck.choice
    verify=ChoiceCheck.verify
    def setUp(self):
        ChoiceCheck.setUp(self)
        self.addCleanup(lambda:self.assertEqual(self.client.writes,[]))

    def test_same_entry_possible_other_household_and_untrusted_marker_never_confirm(self):
        # Both hypothetical Sonos households can contain FV:1/1 and Twin.
        # Standard Core player identity carries no household relation here;
        # equal entry or a free state attribute cannot supply it.
        raw_row(self.client,Q)["labels"]=[TAG,"sound_cloud"]
        raw_state(self.client,M)["attributes"]["household_id"]="fictional_house_a"
        raw_state(self.client,Q)["attributes"]["household_id"]="fictional_house_b"
        raw_state(self.client,A)["attributes"]["household_id"]="fictional_house_a"
        req=self.choice()
        for player in (M,Q):
            member="registry:"+raw_row(self.client,player)["id"]
            out=self.verify(dict(req,player=member))
            self.assertEqual(out["status"],"music_choice",out)
            self.assertEqual(out["player_household_binding"],"unresolved")
            self.assertEqual(out["native_binding"],"unresolved")
            self.assertEqual(out["effect"],"none")
            self.assertNotIn("fictional_house",str(out))
        raw_row(self.client,Q)["config_entry_id"]="other_catalog_entry"
        req=self.choice()
        self.assertNotEqual(self.verify(dict(req,player="registry:"+raw_row(self.client,Q)["id"]))["status"],"music_choice")

    def test_one_move_two_valid_zones_still_one_identity_not_household_proof(self):
        raw=self.client.home
        raw["labels"].append({"label_id":"other_zone","name":"Other"})
        raw["areas"].append(dict(area_id="other_area"))
        def add(eid,n,platform,uid,labels,state,attrs,area="other_area"):
            raw["entities"].append(dict(entity_id=eid,id=f"{n:032x}",platform=platform,unique_id=uid,labels=labels,
                                       disabled_by=None,hidden_by=None,area_id=area))
            raw["states"].append(dict(entity_id=eid,state=state,attributes=attrs,last_reported=datetime.now(UTC).isoformat()))
        add("binary_sensor.other_anchor",401,"template","other-anchor",["habitus_zone","other_zone"],"off",{"device_class":"occupancy"})
        add("binary_sensor.other_motion",402,"test","other-motion",["other_zone"],"on",{"device_class":"motion"})
        add("input_boolean.other_gate",403,"input_boolean","other-gate",["other_zone"],"on",{})
        other_rule="automation.other_music"
        add(other_rule,404,"automation","other-music",["other_zone"],"on",{"id":"other-music"})
        other_room="fixture_other_room"
        cfg=deepcopy(self.client.rules[R]);cfg["id"]="other-music"
        cfg["trigger"]["entity_id"]="binary_sensor.other_motion"
        cfg["action"]["data"].update(raum=other_room,automatik_prasenz="binary_sensor.other_motion",automatik_freigabe="input_boolean.other_gate")
        self.client.rules[other_rule]=cfg
        raw_state(self.client,N)["attributes"]["plaene"][other_room]=deepcopy(raw_state(self.client,N)["attributes"]["plaene"][ROOM])
        raw_row(self.client,M)["labels"]=[TAG,"other_zone","sound_cloud"]
        snap=self.case.request("/snapshot")
        player="registry:"+raw_row(self.client,M)["id"]
        for rule,tag in ((R,TAG),(other_rule,"other_zone")):
            program=snap["rows"]["programs"][rule]
            preview=program["music_preview"]
            self.assertEqual(preview["players"],[player])
            pair=next(p for p in self.case.app.layouts[stock.USER].allowed if p[1]==tag)
            req=dict(mode="music-choice",ref=snap["layout_ref"],zone_id=pair[0],label_id=tag,rule=rule,
                     member_id="registry:"+raw_row(self.client,rule)["id"],revision=program["revision"],
                     binding=preview["binding"],catalog=snap["rows"]["music_catalog"]["revision"],
                     favorite=snap["rows"]["music_catalog"]["choices"][0]["key"],player=player)
            reply=self.verify(req)
            self.assertEqual(reply["status"],"music_choice",reply)
            self.assertEqual(reply["player_household_binding"],"unresolved")
            self.assertEqual(reply["player"],player)
        self.assertEqual(raw_state(self.client,M)["state"],"playing")

    def test_two_visible_catalogues_same_entry_no_guess(self):
        c=self.client
        x=dict(raw_row(c,A),entity_id="sensor.same_entry_other_house",id="f"*32,unique_id="other-catalog")
        s=dict(deepcopy(raw_state(c,A)),entity_id=x["entity_id"],last_reported=datetime.now(UTC).isoformat())
        c.home["entities"].append(x);c.home["states"].append(s)
        rows=snapshot(c)
        self.assertNotIn("music_catalog",rows)
        self.assertNotIn("music_preview",rows["programs"][R])


class FavoriteRoomCandidate(unittest.TestCase):
    """AP17: equality of literal native keys permits only an optional hint."""
    choice=ChoiceCheck.choice
    setup_review=FavoriteHelperOriginal.setup_review
    read_review=FavoriteHelperOriginal.read_review
    invoke_original=FavoriteHelperOriginal.invoke_original

    def setUp(self):
        FavoriteHelperOriginal.setUp(self)
        self.addCleanup(lambda:self.assertEqual(self.client.writes,[]))
        raw_row(self.client,R)["unique_id"]="music-fixture"
        raw_row(self.client,self.saver)["unique_id"]="native_saver"
        self.client.rules[self.saver]["triggers"][1]["id"]=ROOM
        raw_state(self.client,self.saved)["state"]='{"central":"FV:1/1","'+ROOM+'":""}'
        self.expected=dict(member_id=self.local_member,reason="native_saver_key_matches_controller_room")

    def get_candidate(self,req=None):
        report=self.read_review(req or self.setup_review())
        self.assertEqual(report["status"],"music_helpers",report)
        self.assertEqual(report["mapping"],"unresolved")
        self.assertEqual(report["native_user_required"],True)
        self.assertEqual(report["write_supported"],False)
        self.assertNotIn(ROOM,str(report))
        self.assertNotIn("FV:1/",str(report))
        self.assertNotIn("effective",report)
        return report

    def add_other_zone(self):
        self.client.home["labels"].append({"label_id":"other_zone","name":"Other"})
        self.client.home["areas"].append(dict(area_id="other_area"))
        eid="binary_sensor.other_anchor"
        self.client.home["entities"].append(dict(entity_id=eid,platform="template",unique_id="other_anchor",
            id="e"*32,labels=["habitus_zone","other_zone"],area_id="other_area",disabled_by=None,hidden_by=None))
        self.client.home["states"].append(dict(entity_id=eid,state="off",attributes={"device_class":"occupancy"}))

    def test_exact_key_hint_no_new_snapshot_reads_explicit_bounded_selected_rule_recheck(self):
        req=self.setup_review()
        self.client.commands.clear()
        report=self.get_candidate(req)
        self.assertEqual(report["room_candidate"],self.expected)
        self.assertEqual(next(r for r in report["candidates"] if r["member_id"]==self.local_member)["current"]["kind"],"inherit")
        self.assertEqual(next(r for r in report["candidates"] if r["member_id"]==self.central_member)["current"]["kind"],"favorite")
        selected=[c for c in self.client.commands if c["type"]=="automation/config" and c["entity_id"]==R]
        self.assertEqual(len(selected),3) # ordinary recheck plus exactly two explicit revision reads
        self.assertEqual(self.invoke_original(req,report),dict(status="verified",entity_id=self.local))
        self.client.commands.clear()
        snap=self.case.request("/snapshot")
        self.assertNotIn("room_candidate",str(snap))
        self.assertNotIn(ROOM,str(snap))
        selected=[c for c in self.client.commands if c["type"]=="automation/config" and c["entity_id"]==R]
        self.assertEqual(len(selected),1)
        self.assertFalse(any(c["type"].startswith("history/") or c["type"]=="call_service" for c in self.client.commands))

    def test_central_current_own_current_memory_and_plan_stay_separate(self):
        req=self.setup_review()
        old=self.get_candidate(req)
        raw_state(self.client,self.saved)["state"]='{"central":"FV:1/1","'+ROOM+'":"FV:1/2"}'
        report=self.get_candidate(req)
        self.assertEqual(report["room_candidate"],self.expected)
        C,L=[next(x for x in report["candidates"] if x["entity_id"]==eid) for eid in (self.central,self.local)]
        self.assertEqual(C["current"],C["remembered"])
        self.assertEqual(L["current"]["kind"],"inherit") # old own value still stored
        self.assertEqual(L["remembered"]["kind"],"favorite")
        self.assertNotEqual(L["remembered"]["favorite"],C["remembered"]["favorite"])
        self.assertFalse(L["agrees"])
        self.assertNotEqual(self.invoke_original(req,old)["status"],"verified")
        self.assertEqual(self.invoke_original(req,report)["status"],"verified")
        # Simulate a later deliberate native user choice; no App call.
        raw_state(self.client,self.local)["state"]="Twin · FV:1/2"
        read=self.get_candidate(req)
        L=next(x for x in read["candidates"] if x["entity_id"]==self.local)
        self.assertTrue(L["agrees"]);self.assertEqual(L["current"],L["remembered"])
        # Missing own key is distinct from invalid/missing-catalog FV or a
        # deliberately empty stored value, not evidence for actual fallback.
        raw_state(self.client,self.local)["state"]="Zentrale Vorauswahl"
        for saved,kind in [({},'not_saved'),({ROOM:''},'empty'),({ROOM:'FV:9/9'},'missing_catalog'),({ROOM:None},'unknown')]:
            raw_state(self.client,self.saved)["state"]=__import__('json').dumps(dict(saved,central="FV:1/1"))
            row=next(x for x in self.get_candidate(req)["candidates"] if x["entity_id"]==self.local)
            self.assertEqual(row["remembered"]["kind"],kind)
            self.assertEqual(row["current"]["kind"],"inherit")

    def test_equal_display_name_or_zone_label_without_exact_key_no_hint(self):
        self.client.rules[self.saver]["triggers"][1]["id"]="other_key"
        raw_row(self.client,self.local).update(labels=["sound_cloud",TAG],name=ROOM)
        report=self.get_candidate()
        self.assertIsNone(report["room_candidate"])
        self.assertTrue(next(x for x in report["candidates"] if x["entity_id"]==self.local)["zone_label"])

    def test_default_role_cannot_be_room_hint_even_if_key_matches(self):
        triggers=self.client.rules[self.saver]["triggers"]
        triggers[0]["id"],triggers[1]["id"]=ROOM,"other_key"
        self.assertIsNone(self.get_candidate()["room_candidate"])

    def test_direct_foreign_or_multiple_zone_claim_blocks_preference_but_keeps_review(self):
        self.add_other_zone()
        for tags in (["sound_cloud","other_zone"],["sound_cloud",TAG,"other_zone"]):
            raw_row(self.client,self.local)["labels"]=tags
            report=self.get_candidate()
            self.assertIsNone(report["room_candidate"])
            self.assertIn(self.local_member,[r["member_id"] for r in report["candidates"]])

    def test_unqualified_native_saver_or_selected_rule_id_no_hint(self):
        for eid,value in [(self.saver,"wrong-saver-id"),(R,"wrong-rule-id")]:
            row=raw_row(self.client,eid);original=row["unique_id"];row["unique_id"]=value
            with self.subTest(eid=eid):
                self.assertIsNone(self.get_candidate()["room_candidate"])
            row["unique_id"]=original

    def test_known_other_native_rule_with_same_room_withholds_preference(self):
        eid="automation.second_room"
        raw=self.client.home
        raw["entities"].append(dict(raw_row(self.client,R),entity_id=eid,id="f"*32,unique_id="second-room"))
        raw["states"].append(dict(raw_state(self.client,R),entity_id=eid,attributes={"id":"second-room"}))
        self.client.rules[eid]=dict(deepcopy(self.client.rules[R]),id="second-room")
        self.assertIsNone(self.get_candidate()["room_candidate"])

    def test_known_shared_or_unqualified_literal_room_claim_withholds_preference(self):
        self.add_other_zone()
        eid="automation.shared_room"
        raw=self.client.home
        raw["entities"].append(dict(raw_row(self.client,R),entity_id=eid,id="f"*32,unique_id="shared-room",
                                    labels=[TAG,"other_zone"]))
        raw["states"].append(dict(raw_state(self.client,R),entity_id=eid,attributes={"id":"shared-room"}))
        self.client.rules[eid]=dict(deepcopy(self.client.rules[R]),id="shared-room")
        # A shared rule is not a positively qualified single-zone music
        # preview. Its literal start claim is nevertheless a conflict.
        self.assertIsNone(self.get_candidate()["room_candidate"])

    def test_census_bound_preserves_existing_neutral_review(self):
        raw=self.client.home
        for i in range(31):
            eid="automation.extra_saver_scope_"+str(i)
            uid="extra-scope-"+str(i)
            raw["entities"].append(dict(raw_row(self.client,self.saver),entity_id=eid,id=f"{4096+i:032x}",unique_id=uid))
            raw["states"].append(dict(raw_state(self.client,self.saver),entity_id=eid,attributes={"id":uid}))
            self.client.rules[eid]={"id":uid,"mode":"single","triggers":[],"actions":[]}
        req=self.setup_review()
        self.client.commands.clear()
        report=self.get_candidate(req)
        self.assertIsNone(report["room_candidate"])
        self.assertEqual(sum(c["type"]=="automation/config" and c["entity_id"]==R for c in self.client.commands),1)

    def test_changed_selected_rule_revision_before_or_during_optional_census_expires(self):
        for hit in (2,3):
            config=deepcopy(self.client.rules[R])
            req=self.setup_review()
            original=self.client.send
            count=0
            def change(raw):
                nonlocal count
                data=__import__('json').loads(raw)
                if data.get("type")=="automation/config" and data.get("entity_id")==R:
                    count+=1
                    if count==hit:self.client.rules[R]=dict(config,description="changed during review")
                original(raw)
            self.client.send=change
            try:
                self.assertNotEqual(self.read_review(req)["status"],"music_helpers",(hit,count))
                self.assertGreaterEqual(count,hit)
            finally:
                self.client.send=original
                self.client.rules[R]=config

    def test_absent_to_explicit_null_storage_invalidates_original_receipt(self):
        req=self.setup_review()
        raw_state(self.client,self.saved)["state"]='{"central":"FV:1/1"}'
        old=self.get_candidate(req)
        raw_state(self.client,self.saved)["state"]='{"central":"FV:1/1","'+ROOM+'":null}'
        self.assertNotEqual(self.invoke_original(req,old)["status"],"verified")
        new=self.get_candidate(req)
        local=next(c for c in new["candidates"] if c["member_id"]==self.local_member)
        self.assertEqual(local["remembered"]["kind"],"unknown")
        self.assertNotEqual(old["review"],new["review"])

    def test_local_rule_census_and_revisions_rechecked_during_explicit_saver_read(self):
        # Before the saver reads, a different literal local room may be
        # harmless. Adding a local rule or converting that rule to the same
        # room during the selected config recheck must remove preference.
        raw=self.client.home
        def add_related(eid,room):
            raw["entities"].append(dict(raw_row(self.client,R),entity_id=eid,id="f"*32,unique_id="local-rival"))
            raw["states"].append(dict(raw_state(self.client,R),entity_id=eid,attributes={"id":"local-rival"}))
            cfg=deepcopy(self.client.rules[R]);cfg["id"]="local-rival";cfg["action"]["data"]["raum"]=room
            self.client.rules[eid]=cfg
        eid="automation.local_rival"
        for existing in (False,True):
            if existing:add_related(eid,"different_room")
            req=self.setup_review()
            original=self.client.send; hits=0
            def change(raw_msg):
                nonlocal hits
                data=__import__('json').loads(raw_msg)
                if data.get("type")=="automation/config" and data.get("entity_id")==R:
                    hits+=1
                    if hits==2:
                        if existing:self.client.rules[eid]["action"]["data"]["raum"]=ROOM
                        else:add_related(eid,ROOM)
                original(raw_msg)
            self.client.send=change
            try:
                report=self.get_candidate(req)
                self.assertIsNone(report["room_candidate"])
                self.assertGreaterEqual(hits,2)
            finally:
                self.client.send=original
                raw["entities"][:]=[r for r in raw["entities"] if r["entity_id"]!=eid]
                raw["states"][:]=[r for r in raw["states"] if r["entity_id"]!=eid]
                self.client.rules.pop(eid,None)

    def test_second_active_saver_and_changed_key_reject_stale_native_original(self):
        req=self.setup_review(); old=self.get_candidate(req)
        self.client.rules[self.saver]["triggers"][1]["id"]="new_key"
        self.assertNotEqual(self.invoke_original(req,old)["status"],"verified")
        self.assertIsNone(self.get_candidate(req)["room_candidate"])
        self.client.rules[self.saver]["triggers"][1]["id"]=ROOM
        other="automation.second_saver"
        raw=self.client.home
        raw["entities"].append(dict(raw_row(self.client,self.saver),entity_id=other,id="f"*32,unique_id="second-saver"))
        raw["states"].append(dict(raw_state(self.client,self.saver),entity_id=other,attributes={"id":"second-saver"}))
        self.client.rules[other]=dict(deepcopy(self.client.rules[self.saver]),id="second-saver")
        self.assertNotEqual(self.read_review(req)["status"],"music_helpers")
        self.assertNotEqual(self.invoke_original(req,old)["status"],"verified")

    def test_catalogue_and_identity_drift_after_initial_review_never_retargets(self):
        req=self.setup_review(); old=self.get_candidate(req)
        raw_row(self.client,self.local)["modified_at"]="2027-01-02T00:01:00Z"
        self.assertNotEqual(self.invoke_original(req,old)["status"],"verified")
        raw_state(self.client,A)["attributes"]["items"]["FV:1/2"]="Changed"
        self.assertNotEqual(self.read_review(req)["status"],"music_helpers")
