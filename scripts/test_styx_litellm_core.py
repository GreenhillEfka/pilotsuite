"""Run in official Home Assistant Core 2026.12.0 with Docker --network none."""

import asyncio
import json
import secrets
import tempfile
from contextlib import AsyncExitStack, asynccontextmanager
from dataclasses import replace
from pathlib import Path

from aiohttp import ClientSession, web
from homeassistant import bootstrap, config_entries, loader
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.const import __version__
from homeassistant.core import HomeAssistant, callback

from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings

CORE_URL = 'http://127.0.0.1:8123'
MODEL = 'pilotsuite-styx'
QUESTION = 'Welche Teilräume sind in der Werkstatt hinterlegt?'


@asynccontextmanager
async def serve(app):
    runner = web.AppRunner(app)
    await runner.setup()
    try:
        listener = web.TCPSite(runner, '127.0.0.1', 0)
        await listener.start()
        yield f'http://127.0.0.1:{runner.addresses[0][1]}'
    finally:
        await runner.cleanup()


@asynccontextmanager
async def socket(client, hass, actor):
    refresh = await hass.auth.async_create_refresh_token(actor, client_id=CORE_URL)
    async with client.ws_connect(CORE_URL + '/api/websocket') as ws:
        assert (await ws.receive_json(timeout=10))['type'] == 'auth_required'
        await ws.send_json({'type': 'auth', 'access_token': hass.auth.async_create_access_token(refresh)})
        assert (await ws.receive_json(timeout=10))['type'] == 'auth_ok'
        yield ws


async def call(ws, seq, kind, **fields):
    await ws.send_json({'id': seq, 'type': kind, **fields})
    result = await ws.receive_json(timeout=20)
    assert result.get('id') == seq and result.get('success'), (kind, result)
    return result.get('result')


async def run(hass, root):
    configuration = {'homeassistant': {'name': 'Fixture', 'latitude': 0, 'longitude': 0,
        'elevation': 0, 'time_zone': 'UTC'}, 'http': {'server_host': '127.0.0.1'},
        'api': {}, 'conversation': {}, 'assist_pipeline': {}}
    assert await bootstrap.async_from_config_dict(configuration, hass) is hass
    await hass.async_start()
    owner = await hass.auth.async_create_user('Fixture administrator', group_ids=[GROUP_ID_ADMIN])
    reader = await hass.auth.async_create_user('Fixture reader', group_ids=[GROUP_ID_USER])
    data = root / 'pilot-data'
    settings = replace(Settings(data, data / 'options.json'), canonical_build=True,
                       ingress_allowed_peers=('127.0.0.2',))
    stock = create_app(settings)
    async with serve(stock):
        zone = await stock[SERVICE_KEY].zones.save(dict(name='Werkstatt', area_ids=['werkbank', 'lager'],
            extra_entity_ids=[], enabled=True, profile='observe'))
    key, broker_key = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    calls, paths, services = [], [], []
    broker = web.Application()

    async def infer(request):
        assert request.headers.get('Authorization') == 'Bearer ' + broker_key
        calls.append(await request.json())
        return web.json_response({'model': 'gpt-6.2-sol', 'focus': 'struktur'})

    broker.router.add_post('/v1/styx/infer', infer)

    @web.middleware
    async def receipt(request, handler):
        paths.append((request.method, request.path))
        return await handler(request)

    @callback
    def service_event(event):
        services.append(event.data['domain'])

    async with AsyncExitStack() as stack:
        client = await stack.enter_async_context(ClientSession())
        broker_url = await stack.enter_async_context(serve(broker))
        settings.options_path.write_text(json.dumps(dict(styx_litellm_key=key, styx_litellm_shared_peer='127.0.0.1',
            styx_assist_zone_id=zone['zone_id'], styx_assist_zone_revision=zone['revision'],
            styx_assist_provider='hermes_inference', styx_assist_model='gpt-6.2-sol',
            styx_assist_hermes_url=broker_url, styx_assist_hermes_key=broker_key)), encoding='utf-8')
        app = create_app(settings)
        app.middlewares.insert(0, receipt)
        base = await stack.enter_async_context(serve(app)) + '/api/v1/styx/openai'
        admin = await stack.enter_async_context(socket(client, hass, owner))
        user = await stack.enter_async_context(socket(client, hass, reader))
        before = await call(admin, 1, 'assist_pipeline/pipeline/list')
        preferred = before['preferred_pipeline']
        assert next(row for row in before['pipelines'] if row['id'] == preferred)['conversation_engine'] == 'conversation.home_assistant'

        flow = hass.config_entries.flow
        entry_form = await flow.async_init('litellm', context={'source': config_entries.SOURCE_USER})
        invalid = await flow.async_configure(entry_form['flow_id'], {'url': base, 'api_key': 'invalid-fixture-key'})
        assert invalid.get('errors') == {'base': 'invalid_auth'}, invalid.get('errors')
        result = await flow.async_configure(entry_form['flow_id'], {'url': base, 'api_key': key})
        assert result['type'] == 'create_entry', (result['type'], result.get('errors'))
        assert result['result'].data['url'] == base + '/v1'
        entry = result['result']
        await hass.async_block_till_done()
        assert entry.state is config_entries.ConfigEntryState.LOADED
        sub = hass.config_entries.subentries
        form = await sub.async_init((result['result'].entry_id, 'conversation'),
                                    context={'source': config_entries.SOURCE_USER})
        assert form['type'] == 'form', form.get('reason')
        agent_setup = await sub.async_configure(form['flow_id'], {'model': MODEL, 'llm_hass_api': [],
                                                                 'prompt': 'Fixture prompt; must not reach broker.'})
        assert agent_setup['type'] == 'create_entry', agent_setup.get('reason')
        await hass.async_block_till_done()
        assert len(entry.subentries) == 1 and next(iter(entry.subentries.values())).subentry_type == 'conversation'
        agents = (await call(admin, 2, 'conversation/agent/list', language='de'))['agents']
        agent = next(row['id'] for row in agents if MODEL in row['name'])
        pipeline = await call(admin, 3, 'assist_pipeline/pipeline/create', name='Styx LiteLLM fixture',
            language='de', conversation_language='de', conversation_engine=agent,
            tts_language=None, tts_engine=None, tts_voice=None, stt_language=None, stt_engine=None,
            wake_word_entity=None, wake_word_id=None, prefer_local_intents=False)
        after = await call(admin, 4, 'assist_pipeline/pipeline/list')
        assert after['preferred_pipeline'] == preferred
        preferred_entry = next(row for row in before['pipelines'] if row['id'] == preferred)
        assert next(row for row in after['pipelines'] if row['id'] == preferred) == preferred_entry
        selected = next(row for row in after['pipelines'] if row['id'] == pipeline['id'])
        assert selected['conversation_engine'] == agent and selected['prefer_local_intents'] is False
        hass.bus.async_listen('call_service', service_event)
        await call(user, 1, 'assist_pipeline/run', pipeline=pipeline['id'], start_stage='intent',
                   end_stage='intent', input={'text': QUESTION})
        answer = ''
        while True:
            event = (await user.receive_json(timeout=10))['event']
            assert event['type'] != 'error', event
            if event['type'] == 'intent-end':
                answer = event['data']['intent_output']['response']['speech']['plain']['speech']
            if event['type'] == 'run-end':
                break
        assert all(term in answer for term in ('Werkstatt', 'werkbank', 'lager', 'Kein Live-Zustand')), answer
        assert calls == [{'text': QUESTION}], calls
        assert not services, services
        assert ('GET', '/api/v1/styx/openai/v1/models') in paths, paths
        assert ('GET', '/api/v1/styx/openai/v1/model/info') in paths, paths
        assert ('POST', '/api/v1/styx/openai/v1/chat/completions') in paths, paths
        print(f'PASS HA Core {__version__}: native LiteLLM discovery, agent selectable, German intent reply, '
              f'zero service calls, unchanged preferred pipeline; HTTP paths {sorted(set(paths))}', flush=True)


async def main():
    assert __version__ == '2026.12.0', __version__
    with tempfile.TemporaryDirectory(prefix='styx-litellm-core-') as scratch:
        hass = HomeAssistant(scratch)
        loader.async_setup(hass)
        hass.config.skip_pip = True
        try:
            await asyncio.wait_for(run(hass, Path(scratch)), 80)
        finally:
            await hass.async_stop(force=True)


if __name__ == '__main__':
    asyncio.run(main())
