"""Only a fixed public result. No session/auth/trace/request/response artifacts.
All outcome input is untrusted: the public result is assembled from a closed
vocabulary and validated counts, never copied from a raw run file.
"""
from pathlib import Path
import json
import sys

STAGES={'source_guard','provision','native24','stage1_7','stage2_4','ui_provision','source_expand','boundary_tests','n10_393','trace_audit'}
PHASES={'core_start','app_start','browser_start','native_login','native_host','presence_module','stale_scope','climate_module','house_lux','native_original','focus_return','native_audit','observations_complete','not_reported'}
BLOCKERS={'fixture_or_observation_not_proven','unapproved_native_host_command','unapproved_native_http_read','unapproved_native_http_post','read_boundary_rejected','native_cleanup_and_complete_oracle_still_required'}
DIAGNOSTICS={'not_reported','other_or_multiple_unproved_commands','subscribe_entities','get_panels','get_services','frontend/get_translations','frontend/get_user_data','lovelace/config','config/entity_registry/list','config/device_registry/list','config/area_registry/list','config/label_registry/list','history/history_during_period','call_service','config_entries/options/flow','auth/long_lived_access_token'}
AUDIT={'not_run','not_reached','structural_only','rejected'}


def result(root,counts,phase,audit,rc):
    if counts not in ((0,0,0),(24,0,0),(24,7,0),(24,7,4)):raise ValueError('invalid predecessor counts')
    if phase not in STAGES or audit not in AUDIT or rc==0:raise ValueError('N10 UI/adapter not yet qualified')
    status='BLOCKED_NOT_QUALIFIED';ui_phase='not_reported';blocker='fixture_or_observation_not_proven';diagnostic='not_reported'
    f=root/'n10-private/outcome.json'
    if f.is_file() and not f.is_symlink() and f.stat().st_size<=4096:
        try:obj=json.loads(f.read_bytes())
        except (OSError,ValueError):obj={}
        if (type(obj) is dict and set(obj)=={'status','phase','blocker','diagnostic_command','full_app_gate'} and obj['full_app_gate'] is False
            and obj['status'] in {'BLOCKED_NOT_QUALIFIED','OBSERVATIONS_ONLY_NOT_QUALIFIED'}
            and obj['phase'] in PHASES and obj['blocker'] in BLOCKERS and obj['diagnostic_command'] in DIAGNOSTICS):
            ui_phase=obj['phase'];blocker=obj['blocker'];diagnostic=obj['diagnostic_command']
            if obj['status']=='OBSERVATIONS_ONLY_NOT_QUALIFIED' and ui_phase=='observations_complete' and audit=='structural_only' and counts==(24,7,4):status='OBSERVATIONS_ONLY_NOT_QUALIFIED'
    return {'status':status,'case':'N10/393','core':'2026.12.3','frontend':'20261125.7','product_commit':'ee4728bb5260d1be2e6fbc58bc007f4dda0ab049','product_tree':'7897bc42bf1ba805d665f4ea9238aa1d332de97e','preceding_test_commit':'edb745a274abd4a30317eed5d5488af2de783e43','native_passed':counts[0],'projection_passed':counts[1],'gateway_backend_passed':counts[2],'stage':phase,'ui_phase':ui_phase,'blocker':blocker,'diagnostic_command':diagnostic,'structural_audit':audit,'full_app_variants_qualified':[],'full_app_variants_still_open':66,'app_adapter_qualified':False}

if __name__=='__main__':
    root=Path(sys.argv[1]);obj=result(root,tuple(map(int,sys.argv[2:5])),sys.argv[5],sys.argv[6],int(sys.argv[7]))
    data=json.dumps(obj,sort_keys=True,indent=2)+'\n'
    with (root/'public/summary.json').open('x') as out:out.write(data)
    print(data,end='')
