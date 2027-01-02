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
