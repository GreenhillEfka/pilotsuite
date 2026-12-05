"""Canonical Ingress only; never mounted on the independent Atlas listener."""
from aiohttp import web
from . import VERSION
from .core.habitus_inventory import LIVE_INVENTORY_RESPONSE_BUDGET

NO_STORE = {'Cache-Control': 'no-store'}


def register_brain_galaxy(app, web_dir, read_inventory, *, shared_assets):
    async def page(_request):
        page_html = (web_dir / 'brain-galaxy.html').read_text(encoding='utf-8')
        scene = (web_dir / 'brain-camera.html').read_text(encoding='utf-8')
        return web.Response(text=page_html.replace('<!-- brain-camera -->', scene).replace('__VERSION__', VERSION),
                            content_type='text/html', headers=NO_STORE)

    async def inventory(request):
        if request.query:
            return web.json_response({'source_status':'invalid_selection', 'zones':[]}, status=400, headers=NO_STORE)
        status, data = await read_inventory(request)
        if status != 'current':
            return web.json_response({'source_status':status, 'zones':[]},
                                     status=200 if status == 'label_missing' else 503, headers=NO_STORE)
        response = web.json_response(data, headers=NO_STORE)
        if (response.content_length or 0) > LIVE_INVENTORY_RESPONSE_BUDGET:
            return web.json_response({'source_status':'limit_exceeded', 'zones':[]}, status=503, headers=NO_STORE)
        return response

    app.router.add_get('/brain', page, allow_head=False)
    app.router.add_get('/api/v1/brain/galaxy', inventory, allow_head=False)
    assets = ('brain-galaxy.js',) if shared_assets else ('brain-galaxy.js', 'chat.css', 'brain-scene.js')
    for name in assets:
        async def asset(_request, path=web_dir/name):
            return web.FileResponse(path, headers={'Cache-Control': 'no-cache'})
        app.router.add_get('/assets/'+name, asset)
