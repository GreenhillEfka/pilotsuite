"""Private, diagnostic-only inventory of pinned installed native wheel paths.
No content, filenames, actual requests, user data or asset hashes are exported
in the public result. A matching path is NOT a transport permission, but may
help distinguish an authentic package asset from an unexplained request.
The Core fixture already verifies the exact frontend package version.
"""
from hashlib import sha256
from pathlib import Path
from urllib.parse import quote

ROOT_FILES={'service_worker.js','sw-modern.js','sw-modern.js.map','sw-legacy.js','sw-legacy.js.map','robots.txt','onboarding.html'}
STATIC_DIRS=('static','frontend_latest','frontend_es5')


def frontend_asset_hashes(frontend_root):
    root=Path(frontend_root).resolve(strict=True)
    if not root.is_dir():return []
    if not (root/'index.html').is_file():return []
    hashes=set()
    def add(f,url=None):
        if f.is_symlink() or not f.is_file() or f.resolve()!=f:return
        if not f.is_relative_to(root):return
        path=url if url is not None else '/'+ '/'.join(quote(part,safe='-._~') for part in f.relative_to(root).parts)
        hashes.add(sha256(path.encode()).hexdigest())
    for name in ROOT_FILES:add(root/name)
    add(root/'authorize.html','/auth/authorize')
    for name in STATIC_DIRS:
        sub=root/name
        if not sub.is_dir() or sub.is_symlink() or sub.resolve()!=sub:continue
        for f in sub.rglob('*'):
            add(f)
            if len(hashes)>100000:return []
    return sorted(hashes)
