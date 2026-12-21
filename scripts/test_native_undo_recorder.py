"""Installed Core schema exact join, synthetic in-memory SQLite only."""
from datetime import datetime,timedelta,timezone
from pathlib import Path
import sys
from types import SimpleNamespace as NS

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from homeassistant.components.recorder.db_schema import Base,States,StatesMeta
from homeassistant.components.recorder.models import ulid_to_bytes_or_none
from homeassistant.core import Context
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from custom_components.pilotsuite_single_action import Binding
from custom_components.pilotsuite_single_action.native_turnon_undo import NativeTurnOnUndo
from custom_components.pilotsuite_single_action.native_undo_recorder import bind_recent_undo,exact_recorder_proofs

def run():
    engine=create_engine("sqlite://")
    Base.metadata.create_all(engine)
    owner=NS(user=NS(id='owner'),refresh_token_id='own-session')
    other=NS(user=owner.user,refresh_token_id=owner.refresh_token_id)
    zone='binary_sensor.demo_zone'
    witnesses=NativeTurnOnUndo(clock=lambda:100)
    t=datetime(2026,12,21,11,0,tzinfo=timezone.utc)
    report={'zone':zone,'actions':[]}
    states={}
    with Session(engine) as session:
        for i in range(3):
            at=t-timedelta(seconds=i)
            prior=at-timedelta(seconds=33)
            entity=f'light.leaf_{i}'
            context=Context()
            metadata=StatesMeta(entity_id=entity)
            session.add(metadata);session.flush()
            off=States(metadata_id=metadata.metadata_id,state='off',last_updated_ts=prior.timestamp())
            session.add(off);session.flush()
            # Third row has same entity and times, but unrelated Recorder context.
            recorded=Context().id if i==2 else context.id
            session.add(States(metadata_id=metadata.metadata_id,state='on',last_updated_ts=at.timestamp(),
                context_id_bin=ulid_to_bytes_or_none(recorded),old_state_id=off.state_id))
            before=NS(state='off',last_updated=prior)
            witnesses.record(owner,Binding(zone,f'registry_{i}',f'rev_{i}',entity),before,context.id)
            states[entity]=NS(entity_id=entity,state='on',context=context,last_updated=at,last_changed=at)
            report['actions'].append({'id':f'{entity}|{at.isoformat()}|off>on','at':at.isoformat()})
        session.flush()
        assert not witnesses.server_candidates(other,zone)
        bound=bind_recent_undo(zone,report,witnesses.server_candidates(owner,zone),states.get)
        assert not any(row.witness for row in bound.materialize(frozenset()))
        proven=exact_recorder_proofs(session,bound.probes())
        assert len(proven)==2
        assert [bool(row.witness) for row in bound.materialize(proven)]==[True,True,False]
        duplicate=states['light.leaf_0']
        metadata=session.query(StatesMeta).filter_by(entity_id=duplicate.entity_id).one()
        session.add(States(metadata_id=metadata.metadata_id,state='on',
            last_updated_ts=duplicate.last_updated.timestamp(),context_id_bin=ulid_to_bytes_or_none(duplicate.context.id)))
        session.flush()
        assert len(exact_recorder_proofs(session,bound.probes()))==1
    print('PASS genuine Recorder schema: exact same-entity predecessor, native context and timestamps; wrong context and duplicate denied')

if __name__=='__main__':
    run()
