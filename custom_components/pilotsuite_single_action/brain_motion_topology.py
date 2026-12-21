"""Private, explicitly confirmed, read-only motion topology configuration."""
from dataclasses import dataclass
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import stat

from .brain_motion_routes import Place


CONFIG_NAME = "pilotsuite_motion_topology.json"
SCHEMA = "pilotsuite-motion-topology/1"
MAX_BYTES = 64 * 1024
MAX_LINKS = 192
_ANCHOR = re.compile(r"binary_sensor\.[a-z0-9_]{1,128}\Z")


@dataclass(frozen=True)
class ScopedTopology:
    """Only links visible through the caller's current workspace assignments."""
    status: str
    revision: str | None = None
    links: tuple = ()


def _place(value):
    if not isinstance(value, dict) or set(value) - {"zone", "room"}:
        raise ValueError("Invalid endpoint")
    zone, room = value.get("zone"), value.get("room", "")
    if (not isinstance(zone, str) or not _ANCHOR.fullmatch(zone) or
            not isinstance(room, str) or len(room) > 160 or room != room.strip() or
            any(not char.isprintable() for char in room)):
        raise ValueError("Invalid endpoint")
    return Place(zone, room)


def parse_confirmed_topology(payload, scoped_places):
    """JSON v1: explicit pairs of {zone, room?}; both endpoints must be visible."""
    if len(payload) > MAX_BYTES:
        return ScopedTopology("invalid")
    try:
        row=json.loads(payload)
        if not isinstance(row, dict) or set(row)!={"schema", "links"} or row["schema"]!=SCHEMA:
            return ScopedTopology("invalid")
        if not isinstance(row["links"], list) or len(row["links"])>MAX_LINKS:
            return ScopedTopology("invalid")
        allowed=set(scoped_places)
        scoped=set()
        for pair in row["links"]:
            if not isinstance(pair, list) or len(pair)!=2:
                return ScopedTopology("invalid")
            a,b=map(_place,pair)
            if a==b:return ScopedTopology("invalid")
            if a in allowed and b in allowed:
                scoped.add(tuple(sorted((a,b))))
    except (ValueError, RecursionError):
        return ScopedTopology("invalid")
    links=tuple(sorted(scoped))
    # No hidden links, names, source timestamp or raw file hash influence
    # the revision shared with a limited user.
    serial=[[[a.zone,a.room],[b.zone,b.room]] for a,b in links]
    revision=sha256(json.dumps([SCHEMA,serial],ensure_ascii=True,separators=(",",":")).encode()).hexdigest()
    return ScopedTopology("scoped",revision,links)


def read_confirmed_topology(config_dir, scoped_places):
    """Read the fixed local config file; never follow links or write it.

    Call from the executor. The native WS endpoint remains read-only. File
    format is managed by the Home Assistant operator, not by this module.
    """
    filename=Path(config_dir)/CONFIG_NAME
    flags=os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW
    try:
        fd=os.open(filename,flags)
    except FileNotFoundError:
        return ScopedTopology("missing")
    except OSError:
        return ScopedTopology("unavailable")
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            return ScopedTopology("unavailable")
        with os.fdopen(os.dup(fd),"rb") as stream:
            return parse_confirmed_topology(stream.read(MAX_BYTES+1),scoped_places)
    except OSError:
        return ScopedTopology("unavailable")
    finally:
        os.close(fd)
