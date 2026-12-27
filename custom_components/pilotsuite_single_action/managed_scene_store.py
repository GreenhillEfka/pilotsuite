"""Private scene records, separate from HA's YAML.

One companion instance owns this DB. No scene entity registration, dispatch,
config enrollment, or migration of existing YAML. Native adapter must use
current authorized, explicitly confirmed zone and registry scope on save;
activation must separately resolve the saved IDs and reauthorize execution.
"""
from collections.abc import Mapping
from dataclasses import dataclass,asdict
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
    revision: int = 1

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
            elif version not in (1,2,3):
                raise ValueError("storage_version_unavailable")
            return con
        except BaseException:
            con.close()
            raise

    @staticmethod
    def _validated(zone,name,targets,bindings,uid):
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
        return saved,payload

    def add(self, zone: str, name: str, targets: Mapping, bindings: Mapping,
            *, uid: str | None=None) -> ManagedScene:
        """Create-only; bindings are current authorized entity_id -> registry ID."""
        uid=uid if uid is not None else "pilotsuite_"+uuid4().hex
        saved,payload=self._validated(zone,name,targets,bindings,uid)
        con=self._connect()
        try:
            con.execute("BEGIN IMMEDIATE")
            if con.execute("SELECT count(*) FROM scene").fetchone()[0]>=_MAX_RECORDS:
                raise ValueError("store_full")
            con.execute("INSERT INTO scene(uid,zone,name,targets) VALUES(?,?,?,?)",(uid,zone,name.strip(),payload))
            con.commit()
        finally:
            con.close()
        return ManagedScene(uid,zone,name.strip(),saved)

    def replace_owned_revision(self, expected: ManagedScene, name, targets, bindings, *, operation=None):
        """Staged offline CAS. No runtime registration or activation authority.

        Callers must separately prove current enrollment and unloaded platform.
        Preserve the exact existing target registry set in this first edit slice.
        """
        if not isinstance(expected,ManagedScene) or type(expected.revision) is not int or not 1<=expected.revision<2**63-1:
            raise ValueError("invalid_revision")
        saved,payload=self._validated(expected.zone,name,targets,bindings,expected.uid)
        if set(saved)!=set(expected.targets):
            raise ValueError("target_set_changed")
        con=self._connect()
        try:
            con.execute("PRAGMA synchronous=FULL")
            con.execute("BEGIN IMMEDIATE")
            version=con.execute("PRAGMA user_version").fetchone()[0]
            column="revision" if version>=2 else "1"
            row=con.execute(f"SELECT uid,zone,name,targets,{column} FROM scene WHERE uid=?",
                            (expected.uid,)).fetchone()
            if row is None or ManagedScene(*row[:3],json.loads(row[3]),row[4])!=expected:
                raise ValueError("revision_conflict")
            if version==3:
                pending=con.execute("SELECT payload FROM revision_recovery WHERE uid=?",(expected.uid,)).fetchone()
                if pending:
                    journal=self._parse_journal(pending[0])
                    successor=ManagedScene(expected.uid,expected.zone,name.strip(),saved,expected.revision+1)
                    if (operation!=journal["operation"] or journal["old"]!=expected or journal["new"]!=successor):
                        raise ValueError("revision_recovery_required")
                elif operation is not None:raise ValueError("revision_recovery_required")
            elif operation is not None:raise ValueError("revision_recovery_required")
            if version==1:
                con.execute("ALTER TABLE scene ADD COLUMN revision INTEGER NOT NULL DEFAULT 1")
                con.execute("PRAGMA user_version=2")
            updated=con.execute("UPDATE scene SET name=?,targets=?,revision=revision+1 "
                                "WHERE uid=? AND zone=? AND revision=?",
                                (name.strip(),payload,expected.uid,expected.zone,expected.revision))
            if updated.rowcount!=1:
                raise ValueError("revision_conflict")
            con.commit()
        finally:
            con.close()
        return ManagedScene(expected.uid,expected.zone,name.strip(),saved,expected.revision+1)

    def list(self) -> tuple[ManagedScene,...]:
        con=self._connect()
        try:
            con.execute("BEGIN")
            column="revision" if con.execute("PRAGMA user_version").fetchone()[0]>=2 else "1"
            rows=con.execute(f"SELECT uid,zone,name,targets,{column} FROM scene ORDER BY uid LIMIT ?",
                             (_MAX_RECORDS+1,)).fetchall()
            if len(rows)>_MAX_RECORDS:
                raise ValueError("store_full")
            return tuple(ManagedScene(uid,zone,name,json.loads(data),revision) for uid,zone,name,data,revision in rows)
        finally:
            con.close()


    @staticmethod
    def _parse_journal(raw):
        data=json.loads(raw)
        if (type(data) is not dict or set(data)!={"entry","operation","actor","scope","registry",
                "entity","labels","old","new"}
            or any(type(data[k]) is not str or not _KEY.fullmatch(data[k])
                   for k in ("entry","operation","actor","registry","entity"))
            or not re.fullmatch(r"[a-f0-9]{32}",data["operation"])
            or not re.fullmatch(r"[a-f0-9]{64}",data["scope"])
            or not re.fullmatch(r"scene\.[a-z0-9_]{1,128}",data["entity"])
            or type(data["labels"]) is not list or len(data["labels"])>128
            or any(type(x) is not str or not _KEY.fullmatch(x) for x in data["labels"])
            or len(set(data["labels"]))!=len(data["labels"])):
            raise ValueError("invalid_recovery_journal")
        for key in ("old","new"):
            row=data[key]
            if type(row) is not dict or set(row)!={"uid","zone","name","targets","revision"}:
                raise ValueError("invalid_recovery_journal")
            record=ManagedScene(**row)
            if (not _UID.fullmatch(record.uid) or type(record.revision) is not int or record.revision<1
                or type(record.targets) is not dict or not record.targets):
                raise ValueError("invalid_recovery_journal")
            data[key]=record
        if ((data["old"].uid,data["old"].zone)!=(data["new"].uid,data["new"].zone)
            or data["new"].revision!=data["old"].revision+1
            or set(data["old"].targets)!=set(data["new"].targets)):
            raise ValueError("invalid_recovery_journal")
        return data

    def begin_recovery(self, *, old,new,entry,operation,actor,scope,registry,entity,labels):
        """Persist the edit fence BEFORE any CAS. No credentials/session token."""
        payload=json.dumps(dict(old=asdict(old),new=asdict(new),entry=entry,operation=operation,
            actor=actor,scope=scope,registry=registry,entity=entity,labels=sorted(labels)),sort_keys=True,allow_nan=False)
        if len(payload)>150000:raise ValueError("recovery_journal_too_large")
        journal=self._parse_journal(payload)
        # Revalidate both states and registry IDs through the owned store parser.
        for record in (old,new):
            targets={v["last_entity"]:v["state"] for v in record.targets.values()}
            bindings={v["last_entity"]:k for k,v in record.targets.items()}
            saved,_=self._validated(record.zone,record.name,targets,bindings,record.uid)
            if saved!=record.targets:raise ValueError("invalid_recovery_journal")
        con=self._connect()
        try:
            con.execute("PRAGMA synchronous=FULL")
            con.execute("BEGIN IMMEDIATE")
            version=con.execute("PRAGMA user_version").fetchone()[0]
            column="revision" if version>=2 else "1"
            row=con.execute(f"SELECT uid,zone,name,targets,{column} FROM scene WHERE uid=?",(old.uid,)).fetchone()
            if row is None or ManagedScene(*row[:3],json.loads(row[3]),row[4])!=old:
                raise ValueError("revision_conflict")
            if version==1:con.execute("ALTER TABLE scene ADD COLUMN revision INTEGER NOT NULL DEFAULT 1")
            if version<3:
                con.execute("CREATE TABLE revision_recovery(uid TEXT PRIMARY KEY,payload TEXT NOT NULL)")
                con.execute("PRAGMA user_version=3")
            if con.execute("SELECT count(*) FROM revision_recovery").fetchone()[0]>=32:
                raise ValueError("recovery_limit")
            con.execute("INSERT INTO revision_recovery(uid,payload) VALUES(?,?)",(old.uid,payload))
            con.commit()
        finally:con.close()
        return journal

    def recovery_records(self):
        con=self._connect()
        try:
            con.execute("BEGIN")
            if con.execute("PRAGMA user_version").fetchone()[0]<3:return ()
            rows=con.execute("SELECT uid,payload FROM revision_recovery LIMIT 33").fetchall()
            if len(rows)>32:raise ValueError("recovery_limit")
            result=[]
            for uid,raw in rows:
                if len(raw)>150000:raise ValueError("invalid_recovery_journal")
                journal=self._parse_journal(raw)
                if journal["old"].uid!=uid:raise ValueError("invalid_recovery_journal")
                result.append(journal)
            return tuple(result)
        finally:con.close()

    def read_recovery_snapshot(self):
        """Existing v3 journal + exact scene record in one read-only transaction.

        Unlike ordinary store access this cannot initialize or migrate files.
        A hot journal that SQLite cannot read safely is unavailable, not reset.
        """
        if not stat.S_ISDIR(self.path.parent.lstat().st_mode):
            raise ValueError("invalid_storage_directory")
        try:info=self.path.lstat()
        except FileNotFoundError:return ()
        if not stat.S_ISREG(info.st_mode) or info.st_mode&0o077:
            raise ValueError("invalid_storage_file")
        con=sqlite3.connect(self.path.absolute().as_uri()+"?mode=ro",uri=True,timeout=2)
        try:
            con.execute("PRAGMA query_only=ON")
            con.execute("BEGIN")
            version=con.execute("PRAGMA user_version").fetchone()[0]
            if version in (1,2):return ()
            if version!=3:raise ValueError("storage_version_unavailable")
            rows=con.execute("SELECT r.uid,r.payload,s.uid,s.zone,s.name,s.targets,s.revision "
                             "FROM revision_recovery r LEFT JOIN scene s ON s.uid=r.uid ORDER BY r.uid LIMIT 33").fetchall()
            if len(rows)>32:raise ValueError("recovery_limit")
            result=[]
            for uid,raw,*stored in rows:
                if len(raw)>150000:raise ValueError("invalid_recovery_journal")
                journal=self._parse_journal(raw)
                if journal["old"].uid!=uid or not stored[0]:raise ValueError("invalid_recovery_journal")
                actual=ManagedScene(*stored[:3],json.loads(stored[3]),stored[4])
                if actual not in (journal["old"],journal["new"]):raise ValueError("revision_conflict")
                for record in (journal["old"],journal["new"]):
                    targets={v["last_entity"]:v["state"] for v in record.targets.values()}
                    bindings={v["last_entity"]:k for k,v in record.targets.items()}
                    saved,_=self._validated(record.zone,record.name,targets,bindings,record.uid)
                    if saved!=record.targets:raise ValueError("invalid_recovery_journal")
                result.append((journal,actual))
            final=self.path.lstat()
            if ((final.st_dev,final.st_ino)!=(info.st_dev,info.st_ino)
                or not stat.S_ISREG(final.st_mode) or final.st_mode&0o077):raise ValueError("storage_changed")
            return tuple(result)
        finally:con.close()

    def clear_recovery(self,journal,actual):
        """Clear only exact operation and exact verified old/new readback."""
        if actual not in (journal["old"],journal["new"]):raise ValueError("revision_conflict")
        con=self._connect()
        try:
            con.execute("PRAGMA synchronous=FULL")
            con.execute("BEGIN IMMEDIATE")
            if con.execute("PRAGMA user_version").fetchone()[0]!=3:raise ValueError("revision_recovery_required")
            row=con.execute("SELECT uid,zone,name,targets,revision FROM scene WHERE uid=?",(actual.uid,)).fetchone()
            pending=con.execute("SELECT payload FROM revision_recovery WHERE uid=?",(actual.uid,)).fetchone()
            if (row is None or ManagedScene(*row[:3],json.loads(row[3]),row[4])!=actual
                or pending is None or self._parse_journal(pending[0])!=journal):
                raise ValueError("revision_conflict")
            con.execute("DELETE FROM revision_recovery WHERE uid=?",(actual.uid,))
            con.commit()
        finally:con.close()
