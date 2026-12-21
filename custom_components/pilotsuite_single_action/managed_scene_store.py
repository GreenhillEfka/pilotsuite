"""Private create-only scene records, separate from HA's YAML.

One companion instance owns this DB. No scene entity registration, dispatch,
config enrollment, or migration of existing YAML. Native adapter must use
current authorized, explicitly confirmed zone and registry scope on save;
activation must separately resolve the saved IDs and reauthorize execution.
"""
from collections.abc import Mapping
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
from uuid import uuid4

from .zone_scene_snapshot import capture_scene

DATABASE="pilotsuite_managed_scenes.sqlite3"
_KEY=re.compile(r"[a-zA-Z0-9._:-]{1,160}")
_UID=re.compile(r"pilotsuite_[a-f0-9]{32}")
_LIGHT=re.compile(r"light\.[a-z0-9_]{1,128}")
_MAX_RECORDS=256


@dataclass(frozen=True)
class ManagedScene:
    uid: str
    zone: str
    name: str
    targets: dict

    @property
    def native_unique_id(self):
        return self.uid


class ManagedSceneStore:
    """Pass the companion-owned, existing HA .storage directory."""

    def __init__(self, storage_dir: Path):
        self.path=Path(storage_dir)/DATABASE

    def _connect(self):
        parent=self.path.parent.lstat()
        if not stat.S_ISDIR(parent.st_mode):
            raise ValueError("invalid_storage_directory")
        try:
            fd=os.open(self.path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
        except FileExistsError:
            info=self.path.lstat()
            if not stat.S_ISREG(info.st_mode) or info.st_mode&0o077:
                raise ValueError("invalid_storage_file")
        else:
            os.close(fd)
        con=sqlite3.connect(self.path,timeout=2)
        try:
            version=con.execute("PRAGMA user_version").fetchone()[0]
            if version==0:
                tables=con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
                if tables:
                    raise ValueError("unknown_storage")
                con.executescript(
                    "BEGIN IMMEDIATE;"
                    "CREATE TABLE IF NOT EXISTS scene(uid TEXT PRIMARY KEY,zone TEXT NOT NULL,"
                    "name TEXT NOT NULL,targets TEXT NOT NULL);"
                    "PRAGMA user_version=1;COMMIT;"
                )
            elif version!=1:
                raise ValueError("storage_version_unavailable")
            return con
        except BaseException:
            con.close()
            raise

    def add(self, zone: str, name: str, targets: Mapping, bindings: Mapping,
            *, uid: str | None=None) -> ManagedScene:
        """Create-only; bindings are current authorized entity_id -> registry ID."""
        uid=uid if uid is not None else "pilotsuite_"+uuid4().hex
        if (not isinstance(uid,str) or not _UID.fullmatch(uid) or not isinstance(zone,str)
            or not _KEY.fullmatch(zone) or not isinstance(name,str) or not 1<=len(name.strip())<=120
            or any(ord(char)<32 or ord(char)==127 for char in name)
            or not isinstance(targets,Mapping) or not 1<=len(targets)<=128):
            raise ValueError("invalid_scene")
        states={}
        seen=set()
        for entity,state in targets.items():
            reg=bindings.get(entity)
            if (not isinstance(entity,str) or not _LIGHT.fullmatch(entity) or
                not isinstance(reg,str) or not _KEY.fullmatch(reg) or reg in seen or
                not isinstance(state,dict) or not 1<=len(state)<=4):
                raise ValueError("invalid_scope")
            seen.add(reg)
            states[entity]={"entity_id":entity,"state":state.get("state"),
                           "attributes":{key:value for key,value in state.items() if key!="state"}}
        captured=capture_scene(states,set(states),{"light"})
        if captured.skipped or captured.entities!=targets:
            raise ValueError("invalid_scene_state")
        saved={bindings[entity]:{"last_entity":entity,"state":state}
               for entity,state in captured.entities.items()}
        payload=json.dumps(saved,sort_keys=True,allow_nan=False)
        if len(payload)>65536:
            raise ValueError("scene_too_large")
        con=self._connect()
        try:
            con.execute("BEGIN IMMEDIATE")
            if con.execute("SELECT count(*) FROM scene").fetchone()[0]>=_MAX_RECORDS:
                raise ValueError("store_full")
            con.execute("INSERT INTO scene VALUES(?,?,?,?)",(uid,zone,name.strip(),payload))
            con.commit()
        finally:
            con.close()
        return ManagedScene(uid,zone,name.strip(),saved)

    def list(self) -> tuple[ManagedScene,...]:
        con=self._connect()
        try:
            rows=con.execute("SELECT uid,zone,name,targets FROM scene ORDER BY uid LIMIT ?",
                             (_MAX_RECORDS+1,)).fetchall()
            if len(rows)>_MAX_RECORDS:
                raise ValueError("store_full")
            return tuple(ManagedScene(uid,zone,name,json.loads(data)) for uid,zone,name,data in rows)
        finally:
            con.close()
