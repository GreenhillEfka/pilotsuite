"""Live REST route reference and separately reviewed Swagger test recipes."""
import json
from pathlib import Path
import re
from aiohttp import web

from pilotsuite import VERSION

REQUESTS = {
    "/health": ("Liveness", {"status": "string", "version": "string"}),
    "/health/ready": ("Bereitschaft", {"status":"string", "ready":"boolean"}),
    "/version": ("Versions- und Architekturstand", {"version":"string","architecture":"string"}),
    "/api/v1/status": ("PilotSuite-Laufzeitstatus", {"ready":"boolean"}),
    "/api/v1/moods": ("Berechnete Stimmungen lesen", {"items":"array"}),
    "/api/v1/suggestions": ("Vorliegende Vorschläge lesen", {"items":"array"}),
    "/api/v1/architecture": ("Architektur und Ausführungsgrenzen", {"architecture":"string","read_only_release":"boolean"}),
}
ASSETS = {"swagger-ui-bundle.js":"application/javascript", "swagger-ui.css":"text/css",
          "LICENSE":"text/plain", "NOTICE":"text/plain", "swagger-ui-bundle.js.LICENSE.txt":"text/plain"}
HEADERS = {"Cache-Control":"no-store"}
HTML = """<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>PilotSuite · Swagger</title><link rel="stylesheet" href="swagger-assets/swagger-ui.css">
<script defer src="swagger-assets/swagger-ui-bundle.js"></script><script defer src="swagger-init.js"></script></head>
<body><main><h1>PilotSuite · Swagger</h1>
<p>Die Referenz zeigt die in diesem PilotSuite-Stand registrierten REST-Endpunkte. Beispiele ohne belegten Vertrag werden nicht erfunden.</p>
<p>Tests sind nur für einzeln geprüfte Leseoperationen freigegeben. Es läuft kein API-Test automatisch.</p>
<div aria-label="Swagger-Modus"><button type="button" id="swagger-reference" aria-pressed="true">API-Referenz</button>
<button type="button" id="swagger-try" aria-pressed="false">Geprüfte REST-Lesetests</button></div>
<p>Das Schalten von Habitus-Zonen nutzt stattdessen den bestehenden, als Benutzer angemeldeten Home-Assistant-WebSocket.
Dort gelten die geprüfte Gerätezuordnung, Freigaben und erforderliche Vorschau bzw. Bestätigung.
Swagger öffnet keinen Ersatzweg für Gerätebefehle.</p>
<nav aria-label="Dokumentation"><a href="dokumentation">Zur Projekt-Dokumentation</a>
 · <a href="./#ps-native-zones">Zur nativen Zonenbedienung</a>
 · <a href="openapi.json">OpenAPI-JSON</a> · <a href="swagger-assets/LICENSE">Swagger-Lizenz</a></nav>
<p id="swagger-status" role="status">OpenAPI-Beschreibung wird geladen …</p><div id="swagger-ui"></div></main></body></html>"""


def _notes():
    try:
        return json.loads(Path(__file__).with_name("swagger_notes.json").read_text())
    except (OSError,ValueError):
        return {}


def reviewed_openapi(app):
    registered={(route.method,route.resource.canonical) for route in app.router.routes()}
    documented=_notes()
    paths={}
    tested=0
    for method,path in sorted(registered,key=lambda row:(row[1],row[0])):
        if method not in {"GET","POST","PUT","PATCH","DELETE"}:
            continue
        if not path.startswith("/api/") and path not in REQUESTS:
            continue
        has_recipe=method=="GET" and path in REQUESTS
        notes=documented.get(method+" "+path,())
        summary=REQUESTS[path][0] if has_recipe else method+" "+path
        if has_recipe:
            model={"type":"object","properties":{
                k:{"type":v,**({"items":{}} if v=="array" else {})}
                for k,v in REQUESTS[path][1].items()
            }}
            responses={"200":{"description":"PilotSuite-Antwort","content":{"application/json":{"schema":model}}},
                       "403":{"description":"Kein aktiver Ingress-Zugang"}}
            if path=="/health/ready":
                responses["503"]={"description":"PilotSuite noch nicht bereit","content":{"application/json":{"schema":model}}}
            tested+=1
        else:
            # Unknown or intentionally extensive contracts are not replaced
            # with synthetic request bodies, auth rules or success codes.
            responses={"default":{"description":"Antwort abhängig von Operation, Scope und aktuellem System. Kein Testschema hinterlegt."}}
        description=list(notes) if notes else [
            "Diese Route ist in diesem Build registriert. Eine geprüfte Detailbeschreibung ist noch nicht hinterlegt."
        ]
        description.append(
            "Expliziter REST-Lesetest verfügbar." if has_recipe else
            "Nur Referenz. Kein ausführbares Swagger-Rezept und keine Zusage, dass diese Operation in der aktuellen Konfiguration freigeschaltet ist.")
        operation={"summary":summary,"description":"\n\n".join(description),
                   "operationId":method.lower()+"_"+re.sub(r"[^a-zA-Z0-9_]+","_",path).strip("_"),
                   "x-pilotsuite-try":has_recipe,"responses":responses}
        parameters=re.findall(r"\{([a-zA-Z_][a-zA-Z0-9_]*)\}",path)
        if parameters:
            operation["parameters"]=[{"in":"path","name":name,"required":True,"schema":{"type":"string"}} for name in parameters]
        paths.setdefault(path,{})[method.lower()]=operation
    return {"openapi":"3.0.3","info":{"title":"PilotSuite Ingress API","version":VERSION,
            "description":"Registrierte REST-Operationen dieses Builds; native Home-Assistant-WebSocket-Bedienung ist nicht enthalten."},
            "servers":[{"url":"."}],"paths":paths,
            "x-pilotsuite-coverage":{"registered_operations":sum(map(len,paths.values())),"reviewed_read_tests":tested}}


def register_swagger(app, web_dir):
    async def index(request):
        return web.Response(text=HTML,content_type="text/html",headers=HEADERS)

    async def openapi(request):
        return web.json_response(reviewed_openapi(request.app),headers=HEADERS)

    async def initializer(request):
        return web.Response(body=(web_dir/"swagger-init.js").read_bytes(),
                            content_type="application/javascript",headers=HEADERS)

    async def asset(request):
        name=request.match_info["name"]
        if name not in ASSETS:
            raise web.HTTPNotFound()
        return web.Response(body=(web_dir/"swagger-5.32.0"/name).read_bytes(),
                            content_type=ASSETS[name],headers=HEADERS)

    app.router.add_get("/swagger",index,allow_head=False)
    app.router.add_get("/openapi.json",openapi,allow_head=False)
    app.router.add_get("/swagger-init.js",initializer,allow_head=False)
    app.router.add_get("/swagger-assets/{name}",asset,allow_head=False)
