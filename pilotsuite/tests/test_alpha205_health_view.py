"""Synthetic, independent read-only H01 contracts. No HA or network use."""
import json
import unittest

from health_view import project_health, MAX_INCIDENTS, MAX_INCIDENT_ZONE_REFS, MAX_STATES

AS_OF = "2030-01-03T11:00:00Z"
KEY = b"synthetic-owner-health-scope-key" * 2


def zone(n):
    return f"ha-zone-{n:032x}", f"fixture_zone_{n}"


def mid(n):
    return f"registry:{n:032x}"


def row(n, state="off", *, attrs=None, **extra):
    return dict(entity_id=f"sensor.fixture_{n}", state=state,
                attributes={} if attrs is None else attrs, **extra)


def member(n, z, *, device=None, platform="fixture", unit=None):
    return (*z, mid(n), row(n)["entity_id"]), (device, platform, unit)


def projection(members, states, *, zones=(zone(1),), scope_valid=True,
               stream_valid=True, as_of=AS_OF, incident_key=KEY, episodes=(), functional_refs=None):
    return project_health(members, states, zones=zones, scope_valid=scope_valid,
                          stream_valid=stream_valid, as_of=as_of, incident_key=incident_key,
                          episodes=episodes, functional_refs=functional_refs)


def episode(n, *, member_id=mid(10), intent="physical", intent_evidence="user_confirmed",
            expectation="signal_then_effect", expectation_evidence="user_declared",
            signal_status="not_observed", signal_coverage="partial", signal_source="driver_application",
            effect_status="not_observed", effect_coverage="unknown", effect_source="ha_event"):
    return dict(episode_id=f"{n:032x}", member_id=member_id, intent=intent, intent_evidence=intent_evidence,
                expectation=expectation, expectation_evidence=expectation_evidence,
                stages=[dict(stage="signal", status=signal_status, coverage=signal_coverage, source=signal_source),
                        dict(stage="effect", status=effect_status, coverage=effect_coverage, source=effect_source)])


class PassiveHealth(unittest.TestCase):
    def assert_counts(self, view, t=0, r=0, u=0, x=0, c=0):
        self.assertEqual(view["summary"]["counts"], dict(total=t, reported=r, unavailable=u, unknown=x, conflict=c))
        self.assertEqual(t, r+u+x+c)

    def test_exact_membership_counts_shared_devices_separate_and_empty_zone(self):
        z, b, empty = zone(1), zone(2), zone(3)
        members = dict([member(10,z,device="fixture_device"), member(10,b,device="fixture_device"),
                        member(11,z,device="fixture_device"), member(12,b,device=None)])
        states = [row(10,"unavailable"), row(11,"off"), row(12,"0"), row(999,"unavailable")]
        out = projection(members, states, zones={z: "anchor-a", b: "anchor-b", empty: "anchor-c"})
        self.assert_counts(out, 3, 2, 1)
        self.assertEqual(out["summary"]["device_count"],1)
        self.assertEqual(out["summary"]["incident_count"],1)
        self.assertEqual(len(out["incidents"]),1)
        item=out["incidents"][0]
        self.assertEqual(item["zone_ids"],[z[0],b[0]])
        self.assertEqual(item["member_id"],mid(10))
        self.assertEqual(item["kind"],"report_unavailable")
        self.assertEqual(item["intent"],"unknown")
        self.assertEqual(item["expectation"],"none")
        self.assertEqual([x["counts"]["total"] for x in out["zones"]],[2,2,0])
        self.assertEqual([x["device_count"] for x in out["zones"]],[1,1,0])
        self.assertEqual([x["incident_count"] for x in out["zones"]],[1,1,0])
        self.assertEqual(out["incident_total"],1)
        self.assertFalse(out["truncated"])

    def test_report_values_not_heartbeats_or_intentions(self):
        z=zone(1)
        members=dict(member(i,z) for i in range(10,15))
        states=[row(10,"off",last_updated="2000-01-01T00:00:00Z"),
                row(11,"on",last_reported="2001-01-01T00:00:00Z"),
                row(12,"0"), row(13,"0.0"), row(14,"idle")]
        out=projection(members,states)
        self.assert_counts(out,5,5)
        self.assertEqual(out["incidents"],[])
        self.assertTrue(out["stream_valid"])

    def test_report_unavailable_unknown_restored_assumed_and_missing_distinct(self):
        z=zone(1);members=dict(member(i,z) for i in range(10,17))
        states=[row(10,"unavailable"),row(11,"unknown"),row(12,"unavailable",attrs={"restored":True}),
                row(13,"on",attrs={"assumed_state":True}),row(14,"on"),
                dict(entity_id=row(15)["entity_id"], state="on", attributes=None)]
        out=projection(members,states)
        self.assert_counts(out,7,1,1,5)
        self.assertEqual(out["incident_total"],6)
        statuses={x["member_id"]:x["status"] for x in out["incidents"]}
        self.assertEqual(statuses[mid(10)],"reported_unavailable")
        for i in (11,12,13,15,16):self.assertEqual(statuses[mid(i)],"report_unknown")

    def test_duplicates_even_equal_are_conflict_and_no_timestamp(self):
        m=dict([member(10,zone(1)),member(11,zone(1))])
        duplicate=row(10,"on",last_reported=AS_OF)
        out=projection(m,[duplicate,dict(duplicate),row(11,"off"),row(11,"unavailable")])
        self.assert_counts(out,2,c=2)
        for notice in out["incidents"]:
            self.assertEqual(notice["status"],"report_conflict")
            self.assertIsNone(notice["sample_at"])
            self.assertEqual(notice["sample_basis"],"unknown")

    def test_preferred_report_timestamp_utc_fallback_no_future(self):
        members=dict(member(i,zone(1)) for i in range(10,14))
        states=[row(10,"unavailable",last_reported="2030-01-03T11:30:00+01:00",
                    last_updated="2030-01-03T10:00:00Z"),
                row(11,"unknown",last_reported="2030-01-03T12:00:00Z",
                    last_updated="2030-01-03T10:45:00Z"),
                row(12,"unknown",last_reported="2030-01-03T10:45:00",
                    last_updated="not-a-clock"), row(13,"unavailable",last_updated="2030-01-03T12:00:00Z")]
        issues={x["member_id"]:x for x in projection(members,states)["incidents"]}
        self.assertEqual((issues[mid(10)]["sample_at"],issues[mid(10)]["sample_basis"]),
                         ("2030-01-03T10:30:00Z","ha_last_reported"))
        self.assertEqual((issues[mid(11)]["sample_at"],issues[mid(11)]["sample_basis"]),
                         ("2030-01-03T10:45:00Z","ha_last_updated"))
        for i in (12,13):
            self.assertIsNone(issues[mid(i)]["sample_at"]);self.assertEqual(issues[mid(i)]["sample_basis"],"unknown")

    def test_invalid_scope_never_projects_previous_members(self):
        m=dict([member(10,zone(1))])
        for extra in (dict(scope_valid=False),dict(scope_valid=1),dict(stream_valid="yes"),
                      dict(as_of="2030-01-03 11:00:00"),dict(incident_key=b"short")):
            with self.subTest(extra=extra):
                out=projection(m,[row(10,"unavailable")],episodes=[episode(1)],**extra)
                self.assertFalse(out["scope_valid"])
                self.assertFalse(out["stream_valid"]);self.assertIsNone(out["summary"])
                self.assertEqual(out["zones"],[]);self.assertEqual(out["incidents"],[])
                self.assertIsNone(out["as_of"])

    def test_connection_gap_keeps_unknown_roster_without_incident_flood(self):
        m=dict([member(10,zone(1)),member(11,zone(1))])
        for states,args in (([row(10,"on"),row(11,"unavailable")],dict(stream_valid=False)),
                           (None,{}),([{}]* (MAX_STATES+1),{})):
            out=projection(m,states,episodes=[episode(1)],**args)
            self.assert_counts(out,2,x=2);self.assertFalse(out["stream_valid"])
            self.assertTrue(out["scope_valid"]);self.assertEqual(out["incident_total"],0)
            self.assertEqual(out["incidents"],[])

    def test_identity_conflicts_fail_closed_not_name_based_merge(self):
        z,b=zone(1),zone(2); original=member(10,z,device="d")
        conflicting=[
            dict([original, member(10,b,device="other")]),
            dict([original,((*b,mid(10),row(11)["entity_id"]),("d","fixture",None))]),
            dict([original,((*b,mid(12),row(10)["entity_id"]),("d","fixture",None))]),
            dict([original, member(11,zone(3))]),
            dict([original, (("ha-zone-not-valid",z[1],mid(11),row(11)["entity_id"]),(None,None,None))]),
            dict([original, ((*z,"registry:bad",row(11)["entity_id"]),(None,None,None))]),
        ]
        for n,m in enumerate(conflicting):
            with self.subTest(n=n):
                out=projection(m,[row(10,"on"),row(11,"unavailable")],zones=(z,b))
                self.assertFalse(out["scope_valid"]);self.assertEqual(out["incidents"],[])
        self.assertFalse(projection({},[],zones=(z,z))["scope_valid"])
        self.assertFalse(projection({},[],zones=(z,(b[0],z[1])))["scope_valid"])

    def test_no_raw_state_entity_device_label_or_attacker_text(self):
        z=zone(1)
        members=dict([member(10,z,device="PRIVATE_DEVICE",platform="PRIVATE_PLATFORM",unit="PRIVATE_UNIT")])
        states=[row(10,"unavailable",attrs={"friendly_name":"PRIVATE_TEXT","other":"PRIVATE_TOKEN"},
                    context={"user_id":"PRIVATE_ACCOUNT"}, last_updated="2030-01-03T10:00:00Z"),
                dict(entity_id="sensor.foreign_fixture",state="unavailable",attributes={})]
        out=projection(members,states)
        encoded=json.dumps(out,ensure_ascii=False)
        self.assertNotIn("PRIVATE_",encoded);self.assertNotIn("sensor.",encoded)
        self.assertNotIn(z[1],encoded);self.assertNotIn("foreign_fixture",encoded)
        self.assertIn(mid(10),encoded)
        self.assert_counts(out,1,u=1)

    def test_handle_same_across_house_and_two_zones_and_repeat_owner_isolated(self):
        z,b=zone(1),zone(2)
        m=dict([member(10,z),member(10,b)])
        a=projection(m,[row(10,"unavailable")],zones=(z,b))
        repeat=projection(dict(reversed(list(m.items()))),[row(10,"unavailable")],zones=(b,z))
        self.assertEqual(a,repeat)
        same=a["incidents"][0]
        self.assertRegex(same["incident_id"],r"^health:[a-f0-9]{32}$")
        self.assertEqual(same["zone_ids"],[z[0],b[0]])
        diff=projection(m,[row(10,"unavailable")],zones=(z,b),incident_key=b"other"*10)
        self.assertNotEqual(diff["incidents"][0]["incident_id"],same["incident_id"])
        self.assertNotEqual(projection(m,[row(10,"unknown")],zones=(z,b))["incidents"][0]["incident_id"],same["incident_id"])

    def test_incident_cap_retains_full_counts_and_unique_issue_details(self):
        z=zone(1);m=dict(member(i,z) for i in range(100,300))
        out=projection(m,[row(i,"unavailable") for i in range(100,300)])
        self.assert_counts(out,200,u=200)
        self.assertEqual(out["incident_total"],200)
        self.assertEqual(out["summary"]["incident_count"],200)
        self.assertEqual(out["zones"][0]["incident_count"],200)
        self.assertEqual(len(out["incidents"]),MAX_INCIDENTS)
        self.assertTrue(out["truncated"])
        self.assertEqual(len({n["incident_id"] for n in out["incidents"]}),MAX_INCIDENTS)

    def test_shared_refs_never_partially_split_to_fit_wire(self):
        zs=tuple(zone(i) for i in range(1,129))
        m=dict(member(i,z) for i in (200,201,202) for z in zs)
        out=projection(m,[row(i,"unavailable") for i in (200,201,202)],zones=zs)
        self.assert_counts(out,3,u=3);self.assertEqual(out["incident_total"],3)
        self.assertTrue(out["truncated"])
        self.assertEqual(len(out["incidents"]),2)
        self.assertEqual(sum(len(x["zone_ids"]) for x in out["incidents"]),MAX_INCIDENT_ZONE_REFS)
        self.assertTrue(all(x["incident_count"]==3 for x in out["zones"]))
        self.assertTrue(all(len(x["zone_ids"])==128 for x in out["incidents"]))

    def test_synthetic_positive_and_nonobserved_physical_signal_path(self):
        m=dict([member(10,zone(1))]); rows=[row(10,"off")]
        success=episode(1,signal_status="observed",effect_status="observed",effect_coverage="qualified")
        missing=episode(2,signal_status="absent_in_capture",signal_coverage="partial")
        out=projection(m,rows,episodes=[success,missing])
        self.assert_counts(out,1,r=1)
        self.assertEqual(out["incident_total"],1)
        w=out["incidents"][0]
        self.assertEqual((w["kind"],w["status"],w["intent"],w["expectation"],w["evidence"]),
                         ("signal_path_review","path_not_observed","physical","signal_then_effect","supplied_observation"))
        self.assertEqual(w["stages"][0],dict(stage="signal",status="not_observed",coverage="partial",source="driver_application"))
        self.assertEqual(w["stages"][1]["status"],"not_observed")
        self.assertIsNone(w["sample_at"])
        self.assertNotIn("cause",w);self.assertNotIn("controller",json.dumps(w))

    def test_physical_expectation_never_derived_from_off_manual_ha_or_automatic(self):
        m=dict([member(10,zone(1))]);rows=[row(10,"off")]
        for case in ((),[episode(2,intent="automatic",intent_evidence="native_context")],
                     [episode(3,intent="manual_ha",intent_evidence="native_context")],
                     [episode(4,intent="unknown",intent_evidence="none")],
                     [episode(5,intent_evidence="none")],
                     [episode(6,expectation="no_signal_expected")],
                     [episode(7,expectation_evidence="none")],
                     [episode(8,expectation="unqualified")]):
            self.assertEqual(projection(m,rows,episodes=case)["incidents"],[])

    def test_absence_only_with_qualified_capture_and_no_unknown_source_observed(self):
        m=dict([member(10,zone(1))]);rows=[row(10,"off")]
        good=episode(1,signal_status="absent_in_capture",signal_coverage="qualified",
                     effect_status="observed",effect_coverage="partial")
        bad=episode(2,signal_status="absent_in_capture",signal_coverage="qualified",signal_source="user_observation",
                    effect_status="observed",effect_coverage="qualified",effect_source="unknown")
        out=projection(m,rows,episodes=[good,bad])
        facts={x["stages"][0]["source"]:x["stages"] for x in out["incidents"]}
        self.assertEqual(facts["driver_application"][0]["status"],"absent_in_capture")
        self.assertEqual(facts["user_observation"][0]["status"],"not_observed")
        self.assertEqual(facts["user_observation"][0]["coverage"],"unknown")
        self.assertEqual(facts["user_observation"][1]["status"],"unknown")
        self.assertEqual(facts["user_observation"][1]["coverage"],"unknown")

    def test_foreign_malformed_and_duplicate_episodes_not_displayed(self):
        m=dict([member(10,zone(1))]);a=episode(1);b=episode(2,member_id=mid(99))
        c=episode(3);c["stages"][0]["raw_log"]="PRIVATE"
        d=episode(4);d["stages"][1]["stage"]="signal"
        e=episode(5);e["stages"][0]["source"]={"raw":"PRIVATE"}
        f=episode(6);f["episode_id"]=["bad"]
        repeat=projection(m,[row(10,"off")],episodes=[a,dict(a),b,c,d,e,f])
        self.assertEqual(repeat["incident_total"],1)
        conflict=episode(1,signal_status="observed")
        self.assertEqual(projection(m,[row(10,"off")],episodes=[a,conflict,b,c,d,e,f])["incidents"],[])
        self.assertEqual(projection(m,[row(10,"off")],episodes=[conflict,a,b,c,d,e,f])["incidents"],[])

    def test_same_synthetic_episode_has_same_handle_on_all_projections(self):
        z,b=zone(1),zone(2);m=dict([member(10,z),member(10,b)])
        a=projection(m,[row(10,"off")],zones=(z,b),episodes=[episode(1),episode(2)])
        i,j=a["incidents"]
        self.assertNotEqual(i["incident_id"],j["incident_id"])
        self.assertEqual(i["zone_ids"],[z[0],b[0]])
        self.assertEqual(j["zone_ids"],[z[0],b[0]])
        self.assertEqual(a["incident_total"],2)
        self.assertEqual([x["incident_count"] for x in a["zones"]],[2,2])
        self.assertEqual(a,projection(m,[row(10,"off")],zones=(z,b),episodes=[episode(2),episode(1)]))

    def test_representative_scale_fixture_payload_and_full_counts(self):
        zs=tuple(zone(i) for i in range(1,14))
        m=dict(member(i,zs[i%13],device=f"fictional_{i%285}") for i in range(2700))
        for i in range(14):m.update([member(i,zs[(i%13+1)%13],device=f"fictional_{i%285}")])
        states=[row(i,"unavailable" if i%10==0 else "off") for i in range(4392)]
        out=projection(m,states,zones=zs)
        self.assert_counts(out,2700,r=2430,u=270)
        self.assertEqual(out["summary"]["device_count"],285)
        self.assertEqual(sum(z["counts"]["total"] for z in out["zones"]),2714)
        self.assertEqual(out["incident_total"],270)
        self.assertLess(len(json.dumps(out).encode()),50*1024)
        self.assertEqual(len(out["incidents"]),MAX_INCIDENTS)
        self.assertTrue(out["truncated"])


class RelevanceCoverage(unittest.TestCase):
    def assert_notice_counts(self, summary, total, functional, detail):
        self.assertEqual(summary["incident_count"],total)
        self.assertEqual(summary["functional_notice_count"],functional)
        self.assertEqual(summary["inventory_notice_count"],total-functional)
        self.assertEqual(summary["detail_count"],detail)
        self.assertEqual(summary["detail_truncated"],detail<total)

    def test_inventory_only_is_not_a_functional_finding_without_qualification(self):
        z=zone(1);m=dict([member(10,z),member(11,z),member(12,z)])
        rows=[row(10,"unavailable"),row(11,"unknown"),row(12,"off")]
        result=projection(m,rows)
        self.assert_notice_counts(result["summary"],2,0,2)
        self.assert_notice_counts(result["zones"][0],2,0,2)
        self.assertEqual([x["relevance"] for x in result["incidents"]],["inventory_only"]*2)
        self.assertTrue(all(x["zone_relevance"]=={z[0]:"inventory_only"} for x in result["incidents"]))
        self.assertTrue(all(x["intent"]=="unknown" for x in result["incidents"]))

    def test_exact_tuple_roles_and_scope_reject_foreign_same_name_wrong_label_or_unknown_enum(self):
        z,b=zone(1),zone(2)
        a_key,a=member(10,z);b_key,b_val=member(11,b);c_key,c=member(12,b)
        m={a_key:a,b_key:b_val,c_key:c}
        forged=(b[0],z[1],b_key[2],b_key[3])
        same_entity=(z[0],z[1],mid(99),a_key[-1])
        extra=(b[0],b[1],mid(13),row(13)["entity_id"])
        refs={a_key:"configured_reference",forged:"configured_reference",same_entity:"configured_reference",
              extra:"configured_path",b_key:{"role":"configured_reference"},c_key:"inventory_only"}
        result=projection(m,[row(i,"unavailable") for i in (10,11,12)],zones=(z,b),functional_refs=refs)
        self.assert_notice_counts(result["summary"],3,1,3)
        issues={x["member_id"]:x for x in result["incidents"]}
        self.assertEqual(issues[mid(10)]["relevance"],"configured_reference")
        self.assertEqual(issues[mid(11)]["relevance"],"inventory_only")
        self.assertEqual(issues[mid(12)]["relevance"],"inventory_only")
        self.assertEqual(len(result["incidents"]),3)

    def test_shared_role_is_zone_local_and_global_uses_strongest(self):
        z,b=zone(1),zone(2)
        a_key,a=member(10,z);b_key,b_val=member(10,b);m={a_key:a,b_key:b_val}
        result=projection(m,[row(10,"unavailable")],zones=(z,b),functional_refs={a_key:"configured_reference"})
        self.assert_notice_counts(result["summary"],1,1,1)
        self.assert_notice_counts(result["zones"][0],1,1,1)
        self.assert_notice_counts(result["zones"][1],1,0,1)
        issue=result["incidents"][0]
        self.assertEqual(issue["relevance"],"configured_reference")
        self.assertEqual(issue["zone_relevance"],{z[0]:"configured_reference",b[0]:"inventory_only"})
        that_id=issue["incident_id"]
        other=projection(m,[row(10,"unavailable")],zones=(z,b),
                         functional_refs={a_key:"configured_path",b_key:"configured_reference"})
        self.assertEqual(other["incidents"][0]["incident_id"],that_id)
        self.assertEqual(other["incidents"][0]["relevance"],"configured_reference")
        self.assertEqual(other["incidents"][0]["zone_relevance"],{z[0]:"configured_path",b[0]:"configured_reference"})

    def test_377_notice_fixture_reserves_best_per_13_zones_outside_old_64(self):
        zs=tuple(zone(i) for i in range(1,14))
        m=dict(member(i,zs[0]) for i in range(1,353))
        for i,z in enumerate(zs[1:]):
            m.update([member(400+2*i,z),member(401+2*i,z)])
        m.update([member(700,zs[-1])])
        rows=[row(i,"unavailable") for i in range(1,353)]
        rows += [row(400+2*i,"unavailable") for i in range(12)]
        rows += [row(401+2*i,"unknown") for i in range(12)]
        rows += [row(700,"unavailable")]
        roles={member(401+2*i,z)[0]:"configured_path" for i,z in enumerate(zs[1:])}
        roles[member(700,zs[-1])[0]]="configured_reference"
        result=projection(m,rows,zones=zs,functional_refs=roles)
        self.assert_notice_counts(result["summary"],377,13,64)
        self.assertTrue(result["truncated"])
        selected={x["member_id"]:x for x in result["incidents"]}
        for i,z in enumerate(zs[1:]):
            self.assertIn(mid(401+2*i),selected)
            self.assertIn(z[0],selected[mid(401+2*i)]["zone_ids"])
        self.assertIn(mid(700),selected)
        self.assertTrue(any(zs[0][0] in x["zone_ids"] for x in result["incidents"]))
        self.assertTrue(all(z["detail_count"]>=1 for z in result["zones"]))
        self.assertEqual(result["incidents"][0]["relevance"],"configured_reference")
        self.assertEqual(len({x["incident_id"] for x in result["incidents"]}),64)
        for z in result["zones"]:
            c=sum(z["zone_id"] in x["zone_ids"] for x in result["incidents"])
            self.assertEqual(z["detail_count"],c)
            self.assertEqual(z["detail_truncated"],c<z["incident_count"])

    def test_inventory_only_still_represented_when_earlier_zone_has_many_functional_notices(self):
        zs=tuple(zone(i) for i in range(1,14));a=zs[0]
        m=dict(member(i,a) for i in range(10,100))
        m.update(dict(member(100+i,z) for i,z in enumerate(zs[1:])))
        roles={key:"configured_reference" for key in m if key[0]==a[0]}
        rows=[row(i,"unavailable") for i in range(10,112)]
        result=projection(m,rows,zones=zs,functional_refs=roles)
        self.assert_notice_counts(result["summary"],102,90,64)
        for z in zs[1:]:
            found=[x for x in result["incidents"] if z[0] in x["zone_ids"]]
            self.assertEqual(len(found),1)
            self.assertEqual(found[0]["zone_relevance"][z[0]],"inventory_only")

    def test_reservation_uses_local_not_global_role_of_shared_member(self):
        a,b=zone(1),zone(2)
        m=dict(member(i,a) for i in range(10,100))
        # One shared notice is a ref in A, but inventory only in B.
        shared_key,shared=member(10,b);m[shared_key]=shared
        # B's own best proved path must get a reserved detail.
        best_key,best=member(200,b);m[best_key]=best
        roles={key:"configured_reference" for key in m if key[0]==a[0]}
        roles[best_key]="configured_path"
        result=projection(m,[row(i,"unavailable") for i in range(10,100)]+[row(200,"unknown")],
                          zones=(a,b),functional_refs=roles)
        selected={x["member_id"]:x for x in result["incidents"]}
        self.assertIn(mid(200),selected)
        self.assertEqual(selected[mid(200)]["zone_relevance"][b[0]],"configured_path")
        if mid(10) in selected:
            self.assertEqual(selected[mid(10)]["zone_relevance"][b[0]],"inventory_only")
        self.assert_notice_counts(result["zones"][1],2,1,result["zones"][1]["detail_count"])

    def test_more_than_64_affected_zones_explicit_local_truncation_not_foreign_detail(self):
        zs=tuple(zone(i) for i in range(1,71))
        m=dict(member(100+i,z) for i,z in enumerate(zs))
        roles={member(169,zs[-1])[0]:"configured_reference"}
        result=projection(m,[row(i,"unavailable") for i in range(100,170)],zones=zs,functional_refs=roles)
        self.assert_notice_counts(result["summary"],70,1,64)
        self.assertEqual(len(result["zones"]),70)
        self.assertEqual(sum(z["detail_count"] for z in result["zones"]),64)
        self.assertEqual(sum(z["detail_truncated"] for z in result["zones"]),6)
        self.assertEqual(result["zones"][-1]["detail_count"],1)
        for z in result["zones"]:
            details=[x for x in result["incidents"] if z["zone_id"] in x["zone_ids"]]
            self.assert_notice_counts(z,1,z["functional_notice_count"],len(details))

    def test_shared_ref_budget_counts_complete_zone_roles(self):
        zs=tuple(zone(i) for i in range(1,129));m=dict(member(i,z) for i in (200,201,202) for z in zs)
        refs={member(202,zs[-1])[0]:"configured_reference"}
        rows=[row(i,"unavailable") for i in (200,201,202)]
        result=projection(m,rows,zones=zs,functional_refs=refs)
        self.assert_notice_counts(result["summary"],3,1,2)
        self.assertEqual(sum(len(x["zone_ids"]) for x in result["incidents"]),256)
        self.assertIn(mid(202),{x["member_id"] for x in result["incidents"]})
        for x in result["incidents"]:
            self.assertEqual(set(x["zone_relevance"]),set(x["zone_ids"]))
        for z in result["zones"]:
            self.assert_notice_counts(z,3,int(z["zone_id"]==zs[-1][0]),2)

    def test_gap_and_scope_keep_role_fields_consistent_and_withhold_details(self):
        z=zone(1);key,bind=member(10,z)
        gap=projection({key:bind},[row(10,"unavailable")],stream_valid=False,functional_refs={key:"configured_reference"})
        self.assert_notice_counts(gap["summary"],0,0,0)
        self.assert_notice_counts(gap["zones"][0],0,0,0)
        self.assertEqual(gap["incidents"],[])
        withdrawn=projection({key:bind},[row(10,"unavailable")],scope_valid=False,functional_refs={key:"configured_reference"})
        self.assertIsNone(withdrawn["summary"]);self.assertEqual(withdrawn["zones"],[])
        self.assertEqual(withdrawn["incidents"],[])

    def test_role_change_does_not_change_reporting_or_incident_identity(self):
        z=zone(1);key,bind=member(10,z);m={key:bind};rows=[row(10,"unavailable")]
        inventory=projection(m,rows)
        function=projection(m,rows,functional_refs={key:"configured_path"})
        self.assertEqual(inventory["summary"]["counts"],function["summary"]["counts"])
        self.assertEqual(inventory["incidents"][0]["incident_id"],function["incidents"][0]["incident_id"])
        self.assertEqual(function["incidents"][0]["status"],"reported_unavailable")
        self.assertEqual(function["incidents"][0]["intent"],"unknown")
        self.assertEqual(function["incidents"][0]["expectation"],"none")


if __name__ == "__main__":
    unittest.main()
