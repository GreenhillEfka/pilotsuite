"""Independent single-player capability and read-only media captions."""
import unittest
from copy import deepcopy
import ha_gateway as g
from tests.new_domain import test_app_access as stock


class MediaBrain(unittest.TestCase):
    def setUp(self):
        self.case=stock.AppAccess()
        self.case.setUp()
        self.addCleanup(self.case.doCleanups)
        self.client=self.case.client

    def choose(self,command,state="playing",features=48,extra=None):
        h=self.client.home
        # Same friendly name does not bind or mirror a second entity.
        for n,e,platform in ((310,"media_player.echo","alexa_media"),(311,"media_player.sonos","sonos")):
            h["entities"].append(dict(id=f"{n:032x}",entity_id=e,platform=platform,
                unique_id="private-"+str(n),labels=["Flur"],disabled_by=None,hidden_by=None))
            attrs=dict(friendly_name="Same",supported_features=features)
            if platform=="sonos":attrs["group_members"]=[e]
            else:attrs.update(extra or {})
            h["states"].append(dict(entity_id=e,state=state,attributes=attrs,last_updated="2027-01-02T10:00:00Z"))
        self.client.services["media_player"]={name:{} for name in ("media_next_track","media_previous_track")}
        snap=self.case.request("/snapshot")
        zid,tag=next(iter(self.case.app.layouts[stock.USER].allowed))
        e="media_player.echo"
        select=dict(ref=snap["layout_ref"],zone_id=zid,label_id=tag,entity_id=e,member_id="registry:"+f"{310:032x}")
        return dict(direct=select,state=state,action=dict(action="media_player."+command,target=dict(entity_id=e),data={}))

    def test_exact_echo_only_no_mirrored_sonos_command_and_no_replay(self):
        data=self.choose("media_next_track",features=32)
        out=self.case.request("/execute",data)
        self.assertEqual(out["status"],"completed",out)
        self.assertEqual(self.case.request("/execute",data)["status"],"target_changed")
        write,=self.client.writes
        self.assertEqual(write["target"],{"entity_id":"media_player.echo"})
        self.assertEqual(write["service"],"media_next_track")

    def test_previous_requires_exact_current_capability(self):
        data=self.choose("media_previous_track",features=16,state="paused")
        self.assertEqual(self.case.request("/execute",data)["status"],"completed")
        self.assertEqual(self.client.writes[0]["target"],{"entity_id":"media_player.echo"})
        self.assertEqual(self.client.writes[0]["service"],"media_previous_track")

    def test_aggregate_markers_and_opaque_platform_never_receive_track(self):
        data=self.choose("media_next_track",features=49)
        st=next(s for s in self.client.home["states"] if s["entity_id"]=="media_player.echo")
        row=next(s for s in self.client.home["entities"] if s["entity_id"]=="media_player.echo")
        initial=deepcopy(st)
        for platform,markers in (("group",{}),("template",{}),("universal",{}),("custom_proxy",{}),
              ("alexa_media",{"entity_id":["media_player.sonos"]}),("alexa_media",{"group_entities":[]}),
              ("alexa_media",{"is_group":True}),("alexa_media",{"group_members":["media_player.sonos"]})):
            row["platform"]=platform
            st.clear();st.update(deepcopy(initial));st["attributes"].update(markers)
            snap=self.case.request("/snapshot")
            data["direct"]["ref"]=snap["layout_ref"]
            info=next(s for s in snap["rows"]["states"] if s["entity_id"]=="media_player.echo")["media_info"]
            self.assertFalse(info["next"],(platform,markers,info))
            self.assertNotEqual(self.case.request("/execute",data)["status"],"completed")
            if platform!="custom_proxy":
                self.assertTrue(info["transport_blocked"])
                self.assertNotEqual(self.case.request("/execute",dict(data,action=dict(data["action"],action="media_player.media_pause")))["status"],"completed")
        self.assertFalse(self.client.writes)

    def test_only_exact_self_report_retains_plain_pause_not_track(self):
        eid="media_player.echo"
        data=self.choose("media_pause",features=49)
        self.client.services["media_player"]["media_pause"]={}
        state=next(x for x in self.client.home["states"] if x["entity_id"]==eid)
        for roster in ([],None,[eid,eid],eid,["media_player.sonos"],[eid,"media_player.sonos"],[eid]):
            with self.subTest(roster=roster):
                state["attributes"]["group_members"]=roster
                snap=self.case.request("/snapshot")
                data["direct"]["ref"]=snap["layout_ref"]
                info=next(x for x in snap["rows"]["states"] if x["entity_id"]==eid)["media_info"]
                self.assertFalse(info["next"] or info["previous"])
                solo=roster==[eid]
                self.assertEqual(info.get("transport_blocked",False),not solo)
                track=dict(data,action=dict(data["action"],action="media_player.media_next_track"))
                self.assertNotEqual(self.case.request("/execute",track)["status"],"completed")
                self.assertEqual(self.case.request("/execute",data)["status"]=="completed",solo)
        request,=self.client.writes
        self.assertEqual((request["target"],request["service"]),({"entity_id":eid},"media_pause"))

    def test_idle_forbidden_even_when_flags_report_support(self):
        data=self.choose("media_next_track",state="idle")
        self.assertNotEqual(self.case.request("/execute",data)["status"],"completed")
        self.assertFalse(self.client.writes)

    def test_fresh_group_and_changed_capability_fail_closed(self):
        data=self.choose("media_previous_track",features=16)
        st=next(s for s in self.client.home["states"] if s["entity_id"]=="media_player.echo")
        original=deepcopy(st)
        for attrs in [{"group_members":["media_player.echo","media_player.sonos"]},{"supported_features":32},{"restored":True}]:
            st.clear();st.update(deepcopy(original));st["attributes"].update(attrs)
            self.assertNotEqual(self.case.request("/execute",data)["status"],"completed")
        st.clear();st.update(original)
        self.assertNotEqual(self.case.request("/execute",dict(data,group=[data["direct"]["member_id"]]))["status"],"completed")
        self.assertFalse(self.client.writes)

    def test_playlist_and_source_list_are_reports_only_not_uri_or_album_guesses(self):
        e="media_player.echo"
        state=dict(entity_id=e,state="playing",attributes=dict(supported_features=48,
             media_title="Own track",media_album_name="Album not a playlist",media_playlist="Native playlist",
             source_list=["Named source","//private/share/a","https://example.invalid","Name B","Named source","file:secret","C:\\private"]))
        p={e:("registry:"+"a"*32,None,"alexa_media")}
        out=g._player_info(e,state,p)
        self.assertEqual(out["playlist"],"Native playlist")
        self.assertEqual(out["sources"],["Named source","Name B"])
        self.assertEqual(out["title"],"Own track")
        for bad in ("private","example.invalid","Album","file:"):
            self.assertNotIn(bad,str(out))
        state["attributes"]["media_playlist"]="https://example.invalid/unknown"
        self.assertNotIn("playlist",g._player_info(e,state,p))
        state["attributes"]["group_members"]=[e]
        self.assertFalse(g._player_info(e,state,p)["next"])
        self.assertFalse(g._player_info(e,state,p)["previous"])
        state["state"]="idle"
        self.assertIsNone(g._player_info(e,state,p))
