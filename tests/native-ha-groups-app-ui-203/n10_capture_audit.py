"""Independent structural trace audit, never the full 66-case qualification.

The old N10 DOM/common criteria and strict evidence validator remain separate.
Authentic native frontend unknown reads and subscription cleanup still require
their own actual observed native laboratory proof.
"""
import argparse,json
from collections import defaultdict
from pathlib import Path

from n10_read_contract import check_gateway_request,check_host_request,check_owner_reply,require


def audit_gateway(rows,fixture):
    grouped=defaultdict(list)
    for row in rows:
        require(row.get("origin")=="installed_gateway","wrong Gateway trace origin")
        grouped[row["connection"]].append(row)
    require(grouped,"missing actual Gateway connections")
    phases=set()
    for connection,trace in grouped.items():
        phase=trace[0]["phase"];phases.add(phase)
        require(all(r["phase"]==phase for r in trace),"phase changed on Gateway connection")
        require(trace[0]["kind"]=="open" and trace[-1]["kind"]=="close","unclosed Gateway connection")
        seen=set();pending={};owner=False;registry={};raw=[];semantic=[];auth=[]
        for r in trace[1:-1]:
            k=r["kind"]
            if k=="received_frame":raw.append(r["response"])
            elif k in ("auth_required","auth_ok"):
                auth.append(k);semantic.append(r["response"])
            elif k=="auth_send":auth.append(k)
            elif k=="request":
                q=r["request"];kind=check_gateway_request(phase,q,fixture["entities"],[],owner)
                require(q["id"] not in seen and auth==["auth_required","auth_send","auth_ok"],"bad Gateway lifecycle")
                if kind=="config/entity_registry/get_entries":
                    require(set(q["entity_ids"])<=set(registry),"target not read in same registry")
                seen.add(q["id"]);pending[q["id"]]=q
            elif k=="response":
                response=r["response"];semantic.append(response);q=pending.pop(response["id"],None)
                require(q is not None,"unmatched Gateway response")
                if q["type"]=="config/auth/list":owner=check_owner_reply(response,fixture["owner"])
                if q["type"]=="config/entity_registry/list" and response.get("success") is True:
                    values=response["result"];registry={x["entity_id"]:x["id"] for x in values}
                    require(len(registry)==len(values)==len(set(registry.values())),"ambiguous registry")
            else:raise ValueError("unapproved Gateway trace row: "+k)
        require(not pending and owner and raw==semantic,"unmatched/missing raw Gateway response")
    require({"snapshot","zone-services/presence-source-review","original"}<=phases,"missing Gateway path")


def audit_host(rows,sources,fixture):
    source_ids={r["connection"]:r for r in sources}
    require(len(source_ids)==len(sources) and all(r["parent"] is True for r in sources),"ambiguous host source")
    grouped=defaultdict(list)
    for r in rows:
        require(r.get("origin")=="native_frontend_parent","wrong native host origin")
        grouped[r["connection"]].append(r)
    require(set(grouped)==set(source_ids) and grouped,"host source/trace mismatch")
    unproved=[];original_receipts=[]
    for connection,trace in grouped.items():
        require(trace[0]["kind"]=="open" and trace[-1]["kind"]=="socket_closed","host socket not closed")
        owner_reply=False;owner=False;auth=[];seen=set();pending={};active={};original=None;phase="bootstrap"
        for row in trace[1:-1]:
            kind=row["kind"]
            if kind in ("auth_required","auth_send","auth_ok"):auth.append(kind)
            elif kind=="owner_confirmed":
                require(owner_reply and row["actor"]==fixture["owner"],"unverified parent actor")
                owner=True;phase="workspace"
            elif kind=="original_scope":
                entity=row["entity_id"]
                require(owner and entity==fixture["lux"]["entity"]==row["request"]["entity_id"]
                     ==row["response"]["entity_id"] and row["response"]["status"]=="verified",
                     "Original proof mismatch")
                original=entity;phase="original";original_receipts.append(entity)
            elif kind=="original_return":
                require(phase=="original" and original==row["entity_id"],"wrong Original return")
                phase="workspace";original=None
            elif kind=="request":
                q=row["request"];require(row["phase"]==phase,"frontend phase mismatch")
                check_host_request(phase,q,fixture["entities"],original,active)
                require(auth==["auth_required","auth_send","auth_ok"] and q["id"] not in seen
                        and (phase=="bootstrap" or owner),"host owner/session mismatch")
                seen.add(q["id"]);pending[q["id"]]=q
            elif kind=="response":
                r=row["response"];q=pending.pop(r["id"],None);require(q is not None,"unmatched host reply")
                if q["type"]=="auth/current_user":
                    owner_reply=r.get("success") is True and r["result"]["id"]==fixture["owner"] and r["result"]["is_admin"] is True
                    require(owner_reply,"wrong native actor")
                if q["type"]=="subscribe_events":
                    require(r.get("success") is True,"subscription unacknowledged");active[r["id"]]=q["event_type"]
                if q["type"]=="unsubscribe_events":
                    require(r.get("success") is True and q["subscription"] in active,"unproven subscription cleanup")
                    active.pop(q["subscription"])
            elif kind=="event":
                r=row["response"]
                require(active.get(r["id"])==r["event"]["event_type"],"unowned native host event")
                if r["event"]["event_type"]=="state_changed":
                    require(r["event"]["data"]["entity_id"] in fixture["entities"],"foreign state event")
            else:raise ValueError("unapproved native host trace row: "+kind)
        require(not pending and original is None,"unresolved host request or dialog")
        require(sorted(active)==trace[-1]["acked_live_at_close"],"unproved subscription inventory at actual socket close")
        if active:unproved.append({"connection":connection,"ids":sorted(active)})
    require(original_receipts==[fixture["lux"]["entity"]],"verified Original path not unique")
    return unproved


def check(proof):
    f=proof["fixture"]
    require(proof["forbidden"]==[] and proof["product"]["forbidden"]==[] and proof["product"]["write_plans"]==0,
            "forbidden boundary operation")
    require(proof["iframeSocketAttempts"]==[],"App iframe attempted native socket")
    require(proof["native"]["before"]==proof["native"]["after"] and proof["native"]["events"]==[]
            and proof["native"]["remaining_flows"]==[],"native changes/flow during read")
    require(proof["actual_targets_before_stale_response"]==proof["actual_targets_after_stale_response"]
            and proof["selected_zone_during_stale_response"]==proof["expected_selected_zone"],
            "stale target/scope drift")
    require(proof["commitAvailable"] is False,"group-role commit control present")
    audit_gateway(proof["product"]["wire"],f)
    unknown_cleanup=audit_host(proof["hostTrace"],proof["hostSources"],f)
    # This independent audit deliberately does not convert an inferred socket
    # closing into evidence of native subscriptions' removal. Nor does it
    # replace the old original N10 DOM/common acceptance checks.
    return dict(status="N10_STRUCTURAL_TRACE_ONLY_NOT_FULLY_QUALIFIED",
                native_cleanup_observation_required=unknown_cleanup,full_app_gate=False)


if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--evidence",type=Path);args=p.parse_args()
    if args.evidence is None:
        print("BLOCKED: no genuine N10 native frontend/InstalledApp trace evidence supplied")
        raise SystemExit(2)
    try:out=check(json.loads(args.evidence.read_bytes()))
    except (ValueError,TypeError,KeyError,OSError) as exc:
        print("NOT QUALIFIED:",exc);raise SystemExit(1)
    print(json.dumps(out))
    raise SystemExit(2)
