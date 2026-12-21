"""Publish one new native scene file to an already enrolled HA include folder.

No HA configuration discovery, folder creation, reload, activation, or existing
file writes. Caller must authenticate the current admin, obtain explicit save
intent, recompute authorized leaf-light scope/current states, and verify that
the fixed directory is enrolled in the actual native HA configuration. This
helper is not a permission grant and never accepts a caller-selected pathname.
"""
from collections.abc import Mapping, Set
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
import stat
from uuid import uuid4

from .zone_scene_snapshot import capture_scene

FOLDER = "pilotsuite_scenes"
_ID = re.compile(r"pilotsuite_[a-f0-9]{32}")
_LIGHT = re.compile(r"light\.[a-z0-9_]{1,128}")
_MAX_BYTES = 64 * 1024
_DIR_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW


@dataclass(frozen=True)
class CreatedScene:
    status: str
    scene_id: str | None = None


def _scene_bytes(scene_id, name, entities, scope):
    if (not isinstance(scene_id,str) or not _ID.fullmatch(scene_id) or not isinstance(name,str)
            or not name.strip() or len(name)>120 or any(ord(char)<32 or ord(char)==127 for char in name)
            or not isinstance(entities,Mapping) or not 1<=len(entities)<=128):
        return None
    states = {}
    for entity, state in entities.items():
        if (not isinstance(entity,str) or not _LIGHT.fullmatch(entity) or entity not in scope
                or not isinstance(state,dict) or not 1<=len(state)<=4):
            return None
        attrs = {key:value for key,value in state.items() if key!="state"}
        states[entity] = {"entity_id":entity,"state":state.get("state"),"attributes":attrs}
    captured = capture_scene(states,set(states),{"light"})
    if captured.skipped or captured.entities != entities:
        return None
    # JSON is a YAML subset. Quoted on/off, no implicit tags and deterministic
    # UTF-8 bytes. The include loader expects a list for each file.
    try:
        data = (json.dumps([{"id":scene_id,"name":name.strip(),"entities":captured.entities}],
            sort_keys=True,ensure_ascii=False,allow_nan=False,indent=2)+"\n").encode()
    except (ValueError,TypeError):
        return None
    return data if len(data)<=_MAX_BYTES else None


def create_native_scene_file(config_dir: str | Path, *, scene_id: str, name: str,
                             entities: Mapping, scope: Set[str]) -> CreatedScene:
    """Atomic no-replace publication; a post-link failure returns uncertainty."""
    data = _scene_bytes(scene_id,name,entities,scope)
    if data is None:
        return CreatedScene("invalid")
    filename = scene_id+".yaml"
    stage = "."+uuid4().hex+".tmp"
    root = folder = None
    staged = linked = False
    try:
        root = os.open(config_dir,_DIR_FLAGS)
        folder = os.open(FOLDER,_DIR_FLAGS,dir_fd=root)
        fd = os.open(stage,os.O_RDWR|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=folder)
        staged = True
        with os.fdopen(fd,"w+b") as output:
            output.write(data)
            output.flush()
            os.fsync(output.fileno())
            output.seek(0)
            if output.read(_MAX_BYTES+1)!=data:
                return CreatedScene("unavailable")
            source = os.fstat(output.fileno())
        # Suspicious staging replacement or directory enrollment swap: refuse
        # rather than link arbitrary content. Normal concurrent creators can race
        # only for the target name; link handles that atomically.
        fresh = os.stat(stage,dir_fd=folder,follow_symlinks=False)
        opened_folder, active_folder = os.fstat(folder), os.stat(FOLDER,dir_fd=root,follow_symlinks=False)
        if ((source.st_dev,source.st_ino)!=(fresh.st_dev,fresh.st_ino) or not stat.S_ISREG(fresh.st_mode)
            or (opened_folder.st_dev,opened_folder.st_ino)!=(active_folder.st_dev,active_folder.st_ino)):
            return CreatedScene("unavailable")
        try:
            os.link(stage,filename,src_dir_fd=folder,dst_dir_fd=folder,follow_symlinks=False)
        except FileExistsError:
            return CreatedScene("id_in_use")
        linked = True
        actual = os.stat(filename,dir_fd=folder,follow_symlinks=False)
        if (source.st_dev,source.st_ino)!=(actual.st_dev,actual.st_ino) or not stat.S_ISREG(actual.st_mode):
            return CreatedScene("written_unconfirmed",scene_id)
        os.unlink(stage,dir_fd=folder)
        staged = False
        os.fsync(folder)
        return CreatedScene("written",scene_id)
    except OSError:
        return CreatedScene("written_unconfirmed",scene_id) if linked else CreatedScene("unavailable")
    finally:
        if folder is not None:
            if staged:
                try: os.unlink(stage,dir_fd=folder)
                except OSError: pass
            os.close(folder)
        if root is not None:
            os.close(root)
