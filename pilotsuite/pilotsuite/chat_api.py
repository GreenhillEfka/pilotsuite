"""Ingress-only PilotSuite chat. Never delegates HA tools or switches providers."""
from __future__ import annotations

import asyncio
import json
import re
from pathlib import Path

from aiohttp import ClientError, ClientSession, ClientTimeout, web

from pilotsuite.core.settings import Settings
from pilotsuite.core.chat_archive import LABELS, bounded, parse_scope, render_archive
from pilotsuite.core.brain_replay import parse_replay, replay_reply, timestamp
from pilotsuite.core.context import ContextStore
from pilotsuite.core import scoped_chat_evidence
from pilotsuite.core.passive_comparison import explain as explain_passive_comparison

from pilotsuite.bundled_ollama import LOCAL_MODELS, PRODUCT_OLLAMA_URL, bundled_running

CLOUD_ENDPOINT = 'https://ollama.com/api/chat'
NO_STORE = {'Cache-Control': 'no-store'}
PROMPT = ('Du bist der lokale Hausassistent von PilotSuite. Antworte auf Deutsch, knapp und konkret. '
          'In dieser Entwicklungsfassung hast du keine Werkzeuge und keine Hausdaten. '
          'Behaupte niemals, etwas am Haus gelesen, geschaltet oder geändert zu haben. '
          'Hausbezogene Aussagen ohne Belege als unbekannt kennzeichnen.')
CLOUD_PROMPT = ('Du unterstützt bei allgemeinen Fragen zu Home Assistant und PilotSuite. '
                'Antworte knapp auf Deutsch. Du hast weder Hausdaten noch Werkzeuge; '
                'behaupte nicht, dass du eine Hausaktion ausgeführt hast.')
PRODUCT_PROMPT = ('Du bist Styx in PilotSuite. Antworte knapp auf Deutsch. Du hast keine Hausdaten und keine '
                  'Werkzeuge. Behaupte nicht, etwas am Haus gelesen, geschaltet oder geändert zu haben.')


class ProviderUnavailable(RuntimeError):
    pass


class InvalidMessage(ValueError):
    pass


def _parse_messages(payload):
    if not isinstance(payload, dict) or set(payload) - {
            'mode', 'model', 'messages', 'cloud_consent', 'archive', 'brain', 'scoped_evidence'}:
        raise InvalidMessage('Ungültige Anfrage.')
    mode, model, messages = (payload.get(key) for key in ('mode', 'model', 'messages'))
    if mode not in ('local', 'cloud') or not isinstance(model, str) or not isinstance(messages, list):
        raise InvalidMessage('Modell und Nachrichten sind erforderlich.')
    if not 1 <= len(messages) <= 11 or len(messages) % 2 != 1:
        raise InvalidMessage('Die letzte Nachricht muss eine Frage sein.')
    for i, msg in enumerate(messages):
        if (not isinstance(msg, dict) or set(msg) != {'role', 'content'} or
                msg['role'] != ('assistant' if i % 2 else 'user') or
                not isinstance(msg['content'], str) or not msg['content'].strip() or
                len(msg['content']) > (5000 if i % 2 else 2500)):
            raise InvalidMessage('Ungültiger Gesprächsverlauf.')
    if sum(len(msg['content']) for msg in messages) > 12000:
        raise InvalidMessage('Gespräch zu lang. Bitte einen neuen Chat beginnen.')
    return mode, model, messages


class HouseChat:
    def __init__(self, settings: Settings, archive: ContextStore, *, trace_reader=None, evidence_source=None,
                 local_url=None, product=False):
        self.product = product
        self.archive = archive
        self.trace_reader = trace_reader
        self.evidence_source = evidence_source
        self.local = PRODUCT_OLLAMA_URL if product else local_url or f'http://127.0.0.1:{settings.ollama_port}'
        self.cloud_key = '' if product else settings.ollama_cloud_key
        self.cloud_models = tuple(dict.fromkeys(m for m in settings.ollama_cloud_models
            if re.fullmatch(r'[A-Za-z0-9._-]+(?::[A-Za-z0-9._-]+)?', m) and len(m) <= 96))
        self.lock = asyncio.Lock()

    async def _json(self, url, *, payload=None, headers=None):
        async with ClientSession(timeout=ClientTimeout(total=8 if payload is None else 115, connect=4),
                                 trust_env=False) as client:
            try:
                async with client.request('GET' if payload is None else 'POST', url,
                        json=payload, headers=headers, allow_redirects=False) as response:
                    if response.status != 200:
                        raise ProviderUnavailable()
                    raw = bytearray()
                    async for chunk in response.content.iter_chunked(8192):
                        raw.extend(chunk)
                        if len(raw) > 256 * 1024:
                            raise ProviderUnavailable()
                    data = json.loads(raw)
                    if not isinstance(data, dict):
                        raise ProviderUnavailable()
                    return data
            except (ClientError, TimeoutError, ValueError, RecursionError):
                raise ProviderUnavailable() from None

    async def local_choices(self, allowed=LOCAL_MODELS):
        rows = (await self._json(self.local+'/api/tags')).get('models')
        if not isinstance(rows, list):
            raise ProviderUnavailable()
        names = {row['name'] for row in rows if isinstance(row, dict)
                 and isinstance(row.get('name'), str) and not row.get('remote_model') and not row.get('remote_host')}
        return [name for name in allowed if name in names]

    async def assist_focus(self, model, text):
        """Use local inference for emphasis, never as the source of a spoken fact."""
        if model not in await self.local_choices((model,)):
            raise ProviderUnavailable()
        data = await self._json(self.local + '/api/chat', payload={
            'model': model, 'stream': False, 'think': False, 'keep_alive': '2m',
            'options': {'num_ctx': 2048, 'num_predict': 32, 'temperature': 0},
            'messages': [
                {'role': 'system', 'content': 'Ordne die deutsche Frage ein. Antworte nur mit struktur '
                 '(gespeicherte Teilräume) oder grenzen (Zustand, Verlauf, Steuerung oder anderes).'},
                {'role': 'user', 'content': text},
            ],
        })
        message = data.get('message')
        if data.get('done') is not True or not isinstance(message, dict) or not isinstance(message.get('content'), str):
            raise ProviderUnavailable()
        if message.get('tool_calls'):
            return 'grenzen'
        content = re.split(r'</think\s*>', message['content'], flags=re.IGNORECASE)[-1].strip()
        return 'struktur' if content == 'struktur' else 'grenzen'

    async def options(self):
        try:
            local, reachable = await self.local_choices(), True
        except ProviderUnavailable:
            if self.product:
                raise
            local, reachable = [], False
        if self.product and not local:
            raise ProviderUnavailable()
        cloud = list(self.cloud_models) if self.cloud_key else []
        return {'local': local, 'local_reachable': reachable, 'cloud': cloud,
                'archive_scopes': [] if self.product else await self.archive.chat_archive_scopes()}

    async def answer(self, payload):
        mode, model, messages = _parse_messages(payload)
        if self.product and (mode != 'local' or len(messages) != 1
                             or set(payload) != {'mode', 'model', 'messages'}):
            raise InvalidMessage('Styx nimmt hier nur eine Textfrage für ein lokales Modell an.')
        if 'scoped_evidence' in payload:
            # Deterministic evidence has no provider; an empty picker is valid only here.
            if (mode != 'local' or (model != '' and model not in LOCAL_MODELS)
                    or 'archive' in payload or 'brain' in payload
                    or payload.get('cloud_consent', False) is not False):
                raise InvalidMessage('Belegfragen sind ausschließlich lokal und kein Archiv- oder Wiedergabeturn.')
            try:
                selection = scoped_chat_evidence.parse_selection(payload['scoped_evidence'])
                if self.lock.locked():
                    raise web.HTTPTooManyRequests(text='Eine Antwort läuft bereits. Bitte kurz warten.')
                async with self.lock:
                    result = await scoped_chat_evidence.answer(self.evidence_source, self.archive, selection, model)
                    explanation = explain_passive_comparison(result['evidence_view'].get('passive_comparison'))
                    if explanation:
                        result['answer'] += ' ' + explanation
                    return result
            except scoped_chat_evidence.InvalidEvidenceSelection as exc:
                raise InvalidMessage(str(exc)) from None
        replay = None
        if 'brain' in payload:
            if mode != 'local' or 'archive' in payload or payload.get('cloud_consent', False) is not False:
                raise InvalidMessage('Wiedergabe ist ausschließlich lokal und kein Archivturn.')
            try:
                replay = parse_replay(payload['brain'])
            except ValueError as exc:
                raise InvalidMessage(str(exc)) from None
        scope = None
        if 'archive' in payload:
            if mode != 'local' or payload.get('cloud_consent', False) is not False:
                raise InvalidMessage('Archivfragen sind ausschließlich lokal.')
            try:
                scope = parse_scope(payload['archive'])
            except ValueError as exc:
                raise InvalidMessage(str(exc)) from None
        if self.lock.locked():
            raise web.HTTPTooManyRequests(text='Eine Antwort läuft bereits. Bitte kurz warten.')
        async with self.lock:
            rows, status = [], 'no_evidence'
            trace_status, original_rows = None, []
            archive_snapshot = None
            allowed: tuple[str, ...] = ()
            if mode == 'local':
                if model not in LOCAL_MODELS:
                    raise InvalidMessage('Dieses lokale Modell ist nicht verfügbar.')
                if payload.get('cloud_consent', False) is not False:
                    raise InvalidMessage('Lokale Anfragen verwenden keine Cloud.')
                if scope is not None:
                    archive_snapshot = await self.archive.chat_archive_snapshot(scope, messages[-1]['content'])
                    status, rows, _ = archive_snapshot
                    if not rows:
                        return self.archive_reply(model, scope, status, rows)
                if replay is not None:
                    status, rows = await self.archive.brain_replay_lookup(replay)
                    if not rows:
                        return replay_reply(replay, status, rows, model)
                    original_rows = rows
                if model not in await self.local_choices():
                    if self.product:
                        raise ProviderUnavailable()
                    raise InvalidMessage('Dieses lokale Modell ist nicht verfügbar.')
                if replay is not None and replay['mode'] == 'recording' and self.trace_reader is not None:
                    status, original_rows = await self.archive.brain_replay_lookup(replay)
                    if not original_rows:
                        return replay_reply(replay, status, original_rows, model)
                    trace_status, trace = await self.trace_reader.read(replay)
                    rows = [row for row in original_rows if row['kind'] != 'trace']
                    if trace_status == 'available':
                        rows.append(trace)
                url, headers, system = self.local+'/api/chat', None, PRODUCT_PROMPT if self.product else PROMPT
            else:
                if not self.cloud_key or model not in self.cloud_models or payload.get('cloud_consent') is not True:
                    raise InvalidMessage('Cloud ist nicht konfiguriert oder wurde für diese Anfrage nicht bestätigt.')
                url, headers, system = CLOUD_ENDPOINT, {'Authorization':'Bearer '+self.cloud_key}, CLOUD_PROMPT
            request = {'model': model, 'stream': False, 'messages':[{'role':'system','content':system}, *messages]}
            if mode == 'local':
                request.update(keep_alive='2m', options={'num_ctx':3072, 'num_predict':300})
                if self.product:
                    request['options'].update(num_thread=4, temperature=0)
                if model == 'qwen3:0.6b':
                    request['think'] = False
            if scope is not None:
                # The selector may change emphasis only. It receives no stored rows
                # and cannot select, omit, rewrite or invent evidence or citations.
                allowed = tuple(kind for kind in LABELS if any(row['kind'] == kind for row in rows))
                request['messages'] = [{'role':'system','content':
                    'Ordne die Frage einem Schwerpunkt zu. Antworte nur mit einem dieser Wörter: '
                    + ', '.join(allowed)}, messages[-1]]
                request['options'].update(num_predict=24, temperature=0)
            if replay is not None:
                # No source rows or entity identifiers enter the model. Its output
                # cannot replace or amend the deterministic evidence verdict.
                allowed = tuple(row['kind'] for row in rows)
                request['messages'] = [{'role': 'system', 'content':
                    'Wähle für die Frage nur einen Schwerpunkt: ' + ', '.join(allowed)}, messages[-1]]
                request['options'].update(num_predict=16, temperature=0)
            data = await self._json(url, payload=request, headers=headers)
            message = data.get('message')
            text = message.get('content') if isinstance(message, dict) else None
            if data.get('done') is not True or not isinstance(message, dict) or not isinstance(text, str):
                raise ProviderUnavailable()
            if self.product and (data.get('model') != model or data.get('remote_model') or data.get('remote_host')
                                 or message.get('role') != 'assistant' or message.get('tool_calls')):
                raise ProviderUnavailable()
            # Some local Qwen variants return a reasoning prefix inside `content`,
            # even with think=false. It must not enter the UI or follow-up history.
            text = re.split(r'</think\s*>', text, flags=re.IGNORECASE)[-1].strip()
            if replay is not None:
                # Recheck the saved event even without a separate Trace reader.
                # Never swap in new rows for the model's original focus selection.
                current, saved = await self.archive.brain_replay_lookup(replay)
                if current != 'supported' or saved != original_rows:
                    return replay_reply(replay, 'no_evidence' if current == 'supported' else current, [], model)
                return replay_reply(replay, status, rows, model, focus=text if text in allowed else None,
                                    trace_status=trace_status)
            if scope is not None:
                # Do not publish stale citations or silently substitute new rows
                # after the model saw a selector for the original evidence.
                current = await self.archive.chat_archive_snapshot(scope, messages[-1]['content'])
                if current != archive_snapshot:
                    return self.archive_reply(model, scope, 'unknown_scope' if current[0] == 'unknown_scope'
                                              else 'no_evidence', [])
                explicit = text in allowed
                return self.archive_reply(model, scope, status, rows, text if explicit else allowed[0],
                                          'model' if explicit else 'default')
            if not text or re.search(r'<think\b', text, flags=re.IGNORECASE):
                raise ProviderUnavailable()
            return {'answer': text[:5000], 'mode': mode, 'model': model}

    @staticmethod
    def archive_reply(model, scope, status, rows, focus=None, presentation=None):
        evidence = [{k: v for k, v in row.items() if k != 'keywords'} for row in rows]
        return {'answer': render_archive(status, rows, scope[2], focus), 'mode': 'local', 'model': model,
                'archive': {'status': status, 'as_of': scope[2], 'evidence': evidence,
                            'presentation': presentation}}


def register_chat(app: web.Application, settings: Settings, web_dir: Path, archive: ContextStore, *, recorder=None,
                  trace_reader=None, reviewed_areas=None, evidence_source=None, synthetic_incidents=None,
                  scoped_only=False):
    product = settings.canonical_build
    from .core.hermes_native_contract import NATIVE_HERMES_READY
    native_hermes=product and NATIVE_HERMES_READY is True
    from pilotsuite.core.styx_settings import ProviderError, StyxSettings, unique_fields
    styx_settings = StyxSettings(settings.data_dir) if product else None
    if not product and not settings.chat_enabled and not scoped_only:
        return
    if product:
        scoped_only = False
        synthetic_incidents = None
    chat = HouseChat(settings, archive, trace_reader=trace_reader, evidence_source=evidence_source, product=product)
    reviewed_areas = dict(reviewed_areas or {})
    if synthetic_incidents is not None:
        from pilotsuite.incident_api import SyntheticAccess, register_incidents
        if (not isinstance(synthetic_incidents, SyntheticAccess) or settings.supervisor_token
                or settings.ollama_cloud_key or settings.ingress_allowed_peers != ('127.0.0.1',)):
            raise ValueError('Synthetic incidents require an isolated local app')
        register_incidents(app, synthetic_incidents)

    async def page(request):
        text = (web_dir/'chat.html').read_text(encoding='utf-8')
        if product and not native_hermes and settings.hermes_catalog_configured:
            text = text.replace('Kein gültiger separater Hermes-Anschluss in der App-Konfiguration bestätigt.',
                                'Hermes API-Passwort in der App-Konfiguration vorhanden; Modellliste noch nicht geprüft. Stand beim App-Start; kein Live-Nachweis.')
        if product:
            text = (text.replace('<body class="house-chat ps-workspace-ready">', '<body class="house-chat ps-workspace-ready" data-chat-product="true">')
                    .replace('class="panel brain-panel" id="brain-map"', 'class="panel brain-panel" id="brain-map" hidden')
                    .replace('  <script defer src="assets/brain-scene.js"></script>\n', '')
                    .replace('id="chat-model-picker"', 'id="chat-model-picker" hidden')
                    .replace('id="chat-model" required', 'id="chat-model"')
                    .replace('ENTWICKLUNG · LOKALER DIALOG', 'LOKALER DIALOG')
                    .replace('Lokale Modelle benötigen kein Cloudkonto. Dieser Test liest und schaltet dein Haus nicht.',
                             'Nur die aktuelle Frage geht an den gewählten Anbieter. Keine Hausdaten, keine Steuerung.'))
        if native_hermes:
            # One credential owner: existing stock App configuration. Core
            # verifies its current options; this page never reads/echoes them.
            text=text.replace('data-chat-product="true"','data-chat-product="true" data-styx-native-hermes="app-config"')
            text=text.replace('id="styx-hermes-legacy"','id="styx-hermes-legacy" hidden')
            text=text.replace('id="styx-hermes-native" hidden','id="styx-hermes-native"')
        text = text.replace('      <!-- brain-camera -->\n', (web_dir/'brain-camera.html').read_text(encoding='utf-8'))
        if synthetic_incidents is not None and synthetic_incidents.windows(request):
            link = ('<p><a href="chat/soundcloud">SoundCloud-Diagnose öffnen</a></p>' if synthetic_incidents.soundcloud
                    else '<p><a href="chat/incidents">Ereigniskette mit Belegen erklären</a></p>')
            text = text.replace('<form id="chat-form">', link + '<form id="chat-form">', 1)
        return web.Response(text=text, content_type='text/html', headers=NO_STORE)

    async def models(request):
        if scoped_only:
            return web.json_response({'local': [], 'local_reachable': True, 'cloud': [],
                                      'archive_scopes': []}, headers=NO_STORE)
        try:
            if product and not bundled_running(request.app):
                raise ProviderUnavailable()
            return web.json_response(await chat.options(), headers=NO_STORE)
        except ProviderUnavailable:
            return web.json_response({'error': 'Das integrierte Modell ist gerade nicht erreichbar.'},
                                     status=503, headers=NO_STORE)

    async def brain(request):
        zones = await archive.brain_catalog(reviewed_areas)
        result = {'schema': 'pilotsuite-brain-v1', 'zones': zones}
        if evidence_source is not None:
            result['evidence_views'] = await scoped_chat_evidence.catalog(evidence_source, archive, zones)
        if scoped_only:
            zone_ids = {v['scope']['zone_id'] for v in result['evidence_views']}
            result['zones'] = [z for z in zones if z['zone_id'] in zone_ids]
            if not scoped_chat_evidence.source_available(evidence_source):
                result['source_status'] = 'unavailable'
        return web.json_response(result, headers=NO_STORE)

    async def recorder_history(request):
        if (request.headers.get('X-PilotSuite-Chat') != '1' or
                request.headers.get('Sec-Fetch-Site') not in (None, 'same-origin')):
            raise web.HTTPForbidden()
        if request.content_type != 'application/json':
            raise web.HTTPUnsupportedMediaType()
        try:
            payload = await request.json()
            if (not isinstance(payload, dict) or set(payload) != {'zone_id','area_id','zone_revision','start','end'}
                    or any(not bounded(payload[key], 128) for key in ('zone_id','area_id'))
                    or type(payload['zone_revision']) is not int or payload['zone_revision'] < 0):
                raise ValueError()
            start, end = timestamp(payload['start']), timestamp(payload['end'])
        except (ValueError, RecursionError):
            return web.json_response({'error':'Ungültiger Recorder-Kontext.'}, status=400, headers=NO_STORE)
        before = await archive.brain_scope_status(payload)
        if before != 'supported':
            return web.json_response({'status':before}, status=403, headers=NO_STORE)
        if recorder is None:
            return web.json_response({'status':'unavailable'}, status=503, headers=NO_STORE)
        state, rows = await recorder.history(payload['zone_id'], payload['area_id'], payload['zone_revision'], start, end)
        after = await archive.brain_scope_status(payload)
        if after != 'supported':
            return web.json_response({'status':after}, status=403, headers=NO_STORE)
        return web.json_response({'mode':'recording', 'source':'ha-mcp:recorder', 'status':state, 'evidence':rows,
                                  'zone_revision':payload['zone_revision'], 'synapse':'static'},
                                 status={'denied':403, 'unavailable':503}.get(state, 200), headers=NO_STORE)

    async def provider_settings(request):
        assert styx_settings is not None
        local_running = bundled_running(request.app)
        try:
            if request.method == 'PUT':
                if (request.headers.get('X-PilotSuite-Chat') != '1' or
                        request.headers.get('Sec-Fetch-Site') not in (None, 'same-origin')):
                    raise web.HTTPForbidden()
                if request.content_type != 'application/json':
                    raise web.HTTPUnsupportedMediaType()
                if (request.charset or 'utf-8').lower() not in ('utf-8', 'utf8'):
                    raise web.HTTPUnsupportedMediaType()
                payload = await request.json(loads=lambda text: json.loads(text, object_pairs_hook=unique_fields))
                result = await styx_settings.save(payload, local_running)
            else:
                result = await styx_settings.view(local_running)
            return web.json_response(result, headers=NO_STORE)
        except (ValueError, RecursionError):
            exc = ProviderError('invalid_request')
            return web.json_response(exc.public(), status=exc.status, headers=NO_STORE)
        except ProviderError as exc:
            return web.json_response(exc.public(), status=exc.status, headers=NO_STORE)

    async def provider_connections(request):
        assert styx_settings is not None
        try:
            if request.method == 'GET':
                result = styx_settings.connections_view()
            else:
                if (request.headers.getall('X-PilotSuite-Chat', []) != ['1'] or
                        request.headers.get('Sec-Fetch-Site') not in (None, 'same-origin') or request.query):
                    raise web.HTTPForbidden()
                if request.method == 'PUT':
                    if (request.content_type != 'application/json' or
                            (request.charset or 'utf-8').lower() not in ('utf-8', 'utf8')):
                        raise web.HTTPUnsupportedMediaType()
                    try:
                        async with asyncio.timeout(3):
                            await request.content.readexactly(4097)
                        raise ValueError()
                    except asyncio.IncompleteReadError as exc:
                        payload = json.loads(exc.partial.decode('utf-8'), object_pairs_hook=unique_fields)
                else:
                    if request.can_read_body:
                        raise ValueError()
                    payload = None
                result = await styx_settings.change_cloud(payload, delete=request.method == 'DELETE')
            return web.json_response(result, headers=NO_STORE)
        except (ValueError, RecursionError, TimeoutError):
            failure = ProviderError('invalid_request')
            return web.json_response(failure.public(), status=failure.status, headers=NO_STORE)
        except ProviderError as exc:
            return web.json_response(exc.public(), status=exc.status, headers=NO_STORE)

    async def ask(request):
        if (request.headers.get('X-PilotSuite-Chat') != '1' or
                request.headers.get('Sec-Fetch-Site') not in (None, 'same-origin')):
            raise web.HTTPForbidden()
        if request.content_type != 'application/json':
            raise web.HTTPUnsupportedMediaType()
        try:
            if styx_settings is not None:
                if (request.charset or 'utf-8').lower() not in ('utf-8', 'utf8'):
                    raise web.HTTPUnsupportedMediaType()
                payload = await request.json(loads=lambda text: json.loads(text, object_pairs_hook=unique_fields))
            else:
                payload = await request.json()
        except (ValueError, RecursionError):
            return web.json_response({'error':'Ungültige Anfrage.'}, status=400, headers=NO_STORE)
        try:
            if styx_settings is not None:
                prefs = styx_settings.read()
                if prefs['primary'] is not None or isinstance(payload, dict) and 'settings_revision' in payload:
                    result = await styx_settings.answer(payload, prefs, bundled_running(request.app), PRODUCT_PROMPT, room_review=True)
                    return web.json_response(result, headers=NO_STORE)
                if isinstance(payload,dict) and set(payload)=={'mode','model','messages'}:
                    mode,model,messages=_parse_messages(payload)
                    if mode=='local' and model in LOCAL_MODELS and len(messages)==1:
                        from .core.styx_zone_turn import zone_turn
                        clarification=zone_turn(messages[0]['content'])
                        if clarification:return web.json_response(clarification,headers=NO_STORE)
            if scoped_only and (not isinstance(payload, dict) or 'scoped_evidence' not in payload):
                raise InvalidMessage('Im Labor ist Styx nur für gewählte synthetische Laufbelege verfügbar.')
            if product and not bundled_running(request.app):
                raise ProviderUnavailable()
            result = await chat.answer(payload)
            status = 503 if result.get('evidence_view', {}).get('status') == 'unavailable' else 200
            return web.json_response(result, status=status, headers=NO_STORE)
        except ProviderError as exc:
            return web.json_response(exc.public(), status=exc.status, headers=NO_STORE)
        except InvalidMessage as exc:
            return web.json_response({'error':str(exc)}, status=400, headers=NO_STORE)
        except ProviderUnavailable:
            return web.json_response({'error':'Gewähltes Modell antwortet gerade nicht. Anbieter wurde nicht gewechselt.'},
                                     status=503, headers=NO_STORE)

    # The migration flag is mirrored into the native package. Never expose
    # the old credential/catalogue route alongside the native provider path.
    if not native_hermes:
        from .hermes_catalog_api import register_hermes_catalogue
        register_hermes_catalogue(app,settings)
        from .hermes_manual_api import register_hermes_manual_chat
        register_hermes_manual_chat(app,settings)
    app.router.add_get('/chat', page)
    app.router.add_get('/api/v1/chat/models', models)
    if styx_settings is not None:
        app.router.add_get('/api/v1/chat/settings', provider_settings, allow_head=False)
        app.router.add_put('/api/v1/chat/settings', provider_settings)
        app.router.add_get('/api/v1/chat/connections', provider_connections, allow_head=False)
        app.router.add_put('/api/v1/chat/connections', provider_connections)
        app.router.add_delete('/api/v1/chat/connections', provider_connections)
    if not product:
        app.router.add_get('/api/v1/chat/brain', brain)
    if not scoped_only and not product:
        app.router.add_post('/api/v1/chat/brain/recorder', recorder_history)
    app.router.add_post('/api/v1/chat', ask)
    for filename in ('chat.js', 'chat.css', 'brain-scene.js'):
        async def asset(request, path=web_dir/filename):
            return web.FileResponse(path, headers={'Cache-Control': 'no-cache'})
        app.router.add_get('/assets/'+filename, asset)
    return styx_settings
