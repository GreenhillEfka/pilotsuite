"""One explicit current HA camera. Discard frames after returning them to the view."""
import base64
from http.client import HTTPConnection, HTTPException
import re
import time

import ha_user_data as ha
from ha_user_data import Problem
import member_view

MAX_IMAGE = 2 * 1024 * 1024
MASTER = re.compile(r"/api/hls/[a-f0-9]{64}/master_playlist\.m3u8")


def _photo(key, eid):
    connection = HTTPConnection("supervisor", timeout=12)
    try:
        # Fixed HA endpoint, no redirects and no caller-provided location.
        connection.request("GET", "/core/api/camera_proxy/" + eid,
                           headers={"Authorization":"Bearer " + key})
        response = connection.getresponse()
        if response.status != 200:
            raise Problem("camera_unavailable")
        media = (response.getheader("Content-Type") or "").partition(";")[0].strip().lower()
        body = response.read(MAX_IMAGE + 1)
        if len(body) > MAX_IMAGE or not (
            media=="image/jpeg" and body.startswith(b"\xff\xd8\xff") and body.endswith(b"\xff\xd9")
            or media=="image/png" and body.startswith(b"\x89PNG\r\n\x1a\n") and body.endswith(b"IEND\xaeB\x60\x82")
        ):
            raise Problem("camera_unavailable")
        return {"status":"still","entity_id":eid,"type":media,
                "received_ms":time.time_ns()//1_000_000,"image":base64.b64encode(body).decode("ascii")}
    except (OSError,HTTPException):
        raise Problem("camera_unavailable") from None
    finally:
        connection.close()


def read(app, link, user, scope, data, live):
    def verify():
        layout = app._reader(user,scope,data.get("ref"))
        selected = member_view.selection(data,layout)
        if not selected or not re.fullmatch(r"camera\.[a-z0-9_]{1,192}",selected[0][-1]):
            raise Problem("selection_expired")
        key,identity = selected
        eid = key[-1]
        raw = ha.read_view(lambda _,kind,**kw:link.ask(kind,**kw),None)
        view = ha.narrow(raw,app.marker)
        if member_view.candidates(view,app.marker).get(key)!=identity:
            raise Problem("selection_expired")
        entries = [e for e in raw["entities"] if e["entity_id"]==eid]
        states = [s for s in raw["states"] if s["entity_id"]==eid]
        if len(entries)!=1 or len(states)!=1:
            raise Problem("selection_expired")
        state = states[0]
        attrs = state.get("attributes")
        if (state.get("state") not in ("idle","recording","streaming")
                or not isinstance(attrs,dict)
                or any(attrs.get(k,False) is not False for k in ("restored","assumed_state"))):
            raise Problem("camera_unavailable")
        features=attrs.get("supported_features")
        if live and (type(features) is not int or features<0 or not features&2):
            raise Problem("camera_unavailable")
        link.human(user)
        app._reader(user,scope,data["ref"])
        return eid,entries[0].get("unique_id"),entries[0].get("modified_at")

    previous = verify()
    eid = previous[0]
    if live:
        result = link.ask("camera/stream",entity_id=eid,format="hls")
        path = result.get("url") if isinstance(result,dict) else None
        if not isinstance(path,str) or not MASTER.fullmatch(path):
            raise Problem("camera_unavailable")
        value = {"status":"live","entity_id":eid,"path":path}
    else:
        value = _photo(app.key,eid)
    if verify()!=previous:
        raise Problem("selection_expired")
    return value
