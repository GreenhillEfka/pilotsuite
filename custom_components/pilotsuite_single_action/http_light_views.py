"""Native opt-in, exact ordinary-light HTTP routes; no proxy or authority expansion."""
from asyncio import IncompleteReadError
import json
from urllib.parse import urlsplit

from aiohttp import web
from homeassistant.components.http import HomeAssistantView

BASE="/api/pilotsuite_single_action/light"
_MAX_BYTES=2048
_FIELDS={
    "inspect":{"zone","entity"},
    "preview":{"zone","entity","action","revision","reported"},
    "confirm":{"zone","entity","receipt","confirmed"},
}


def _response(payload,status=200):
    return web.json_response(payload,status=status,headers={
        "Cache-Control":"no-store", "X-Content-Type-Options":"nosniff"
    })


def valid_origin(value):
    if not isinstance(value,str) or not value or len(value)>256:
        return False
    if any(ord(ch)<=32 or ord(ch)>=127 for ch in value) or any(ch in value for ch in "\\?#"):
        return False
    try:
        split=urlsplit(value)
        port=split.port
        if port is not None and not 1<=port<=65535:
            return False
        return bool(split.hostname and not split.username and not split.password and
            value == f"{split.scheme}://{split.netloc.lower()}" and
            split.scheme in ("https","http") and not split.path and not split.query and
            not split.fragment and (split.scheme=="https" or split.hostname in ("127.0.0.1","::1","localhost")))
    except ValueError:
        return False


def _unique_pairs(pairs):
    result={}
    for key,value in pairs:
        if key in result:
            raise ValueError("duplicate key")
        result[key]=value
    return result


class _NativeLightView(HomeAssistantView):
    requires_auth=True
    # Deliberately not allowed through configured CORS proxies.
    cors_allowed=False

    def __init__(self,adapter,origin):
        self._adapter=adapter
        self._origin=origin

    async def post(self,request):
        origins=request.headers.getall("Origin",[])
        if (origins!=[self._origin] or request.headers.get("Sec-Fetch-Site","same-origin")!="same-origin" or
            request.headers.get("Authorization","").startswith("Bearer ") is not True or
            request.query_string):
            return _response({"status":"unavailable"},403)
        if request.content_type!="application/json" or request.headers.get("Content-Encoding","identity")!="identity":
            return _response({"status":"invalid"},415)
        if request.content_length is None or not 1<=request.content_length<=_MAX_BYTES:
            return _response({"status":"invalid"},413)
        try:
            body=await request.content.readexactly(request.content_length)
            value=json.loads(body.decode("utf-8"),object_pairs_hook=_unique_pairs)
        except (ValueError, UnicodeError, EOFError, IncompleteReadError):
            return _response({"status":"invalid"},400)
        fields=_FIELDS[self.operation]
        if (not isinstance(value,dict) or set(value)!=fields or
            any((type(item) is not bool if key=="confirmed" else
                not isinstance(item,str) or not 1<=len(item)<=160) for key,item in value.items())):
            return _response({"status":"invalid"},400)
        # Exact route selects method; payload can never name a domain, arbitrary
        # service or alternate operation. Adapter revalidates native bearer.
        result=await getattr(self._adapter,self.operation)(request,**value)
        code={"read":200,"preview":200,"submitted":202,"unconfirmed":202,
              "refresh_required":409,"unavailable":403,"refused":403}.get(result.get("status"),403)
        return _response(result if result.get("status") in {
            "read","preview","submitted","unconfirmed","refresh_required","unavailable","refused"
        } else {"status":"unavailable"},code)


class LightInspectView(_NativeLightView):
    operation="inspect"
    url=BASE+"/inspect"
    name="api:pilotsuite_single_action:light:inspect"


class LightPreviewView(_NativeLightView):
    operation="preview"
    url=BASE+"/preview"
    name="api:pilotsuite_single_action:light:preview"


class LightConfirmView(_NativeLightView):
    operation="confirm"
    url=BASE+"/confirm"
    name="api:pilotsuite_single_action:light:confirm"


def register_http_light_fixture_views(hass,adapter,*,origin,fixture_only=False):
    """Call only from an explicitly enrolled disposable fixture, never startup."""
    if fixture_only is not True or not valid_origin(origin):
        return False
    for view in (LightInspectView,LightPreviewView,LightConfirmView):
        hass.http.register_view(view(adapter,origin))
    return True


class LightOpenApiView(HomeAssistantView):
    """Names only the enrolled REST surface, never household objects or tokens."""
    requires_auth=False
    cors_allowed=False
    url=BASE+"/openapi.json"
    name="api:pilotsuite_single_action:light:openapi"

    async def get(self,_request):
        paths={}
        for operation,fields in _FIELDS.items():
            properties={field:({"type":"boolean","enum":[True]} if field=="confirmed"
                else {"type":"string","minLength":1,"maxLength":160}) for field in sorted(fields)}
            if operation=="preview":
                properties["action"]["enum"]=["turn_on","turn_off"]
            paths[BASE+"/"+operation]={"post":{
                "summary":{"inspect":"Inspect existing authorized zone light",
                "preview":"Obtain a short-lived, single-use exact preview",
                "confirm":"Explicitly confirm the exact inspected change"}[operation],
                "requestBody":{"required":True,"content":{"application/json":{"schema":{
                    "type":"object","properties":properties,"required":sorted(fields),
                    "additionalProperties":False}}}},
                "responses":{"200":{"description":"Inspection or preview"},
                  "202":{"description":"Submitted or uncertain; inspect independently, never retry"},
                  "401":{"description":"Not authenticated"}, "403":{"description":"Refused"},
                  "409":{"description":"Refresh the inspection first"}}}}
        return _response({"openapi":"3.0.3","info":{"title":"PilotSuite native light","version":"1",
            "description":"Use a normal Home Assistant session bearer from the enrolled same origin. "
            "Never use Add-on ingress, long-lived tokens, or credential persistence."},
            "servers":[{"url":"/"}],"components":{"securitySchemes":{"nativeSession":{
            "type":"http","scheme":"bearer"}}},"security":[{"nativeSession":[]}],"paths":paths})


def register_native_http_light_views(hass,source,peer,*,origin,**dependencies):
    """Register beside native zones only; auth middleware owns all mutations."""
    if not valid_origin(origin) or not hass.http:
        raise ValueError("invalid native HTTP enrollment")
    from .http_light_confirm import NativeHttpLightConfirm
    adapter=NativeHttpLightConfirm(hass,source,peer,**dependencies)
    for view in (LightInspectView,LightPreviewView,LightConfirmView):
        hass.http.register_view(view(adapter,origin))
    hass.http.register_view(LightOpenApiView())
