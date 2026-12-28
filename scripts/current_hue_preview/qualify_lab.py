#!/usr/bin/env python3
"""Read exact isolated CI Core distribution metadata. No imports of HA or pip execution.

Only a future explicitly reviewed diagnostic workflow may use --missing-only to
construct a mode0600 temporary *missing-only* wheel requirements file. Never
change mismatched installations, use unpinned dependencies or qualify a normal
release. --verify has no output data beyond a fixed success/HOLD label.
"""
import importlib.metadata as md
import json
from pathlib import Path
import re
import sys
import sysconfig

REQUIRED = {
    'homeassistant': '2026.12.3', 'home-assistant-frontend': '20261125.7',
    'aiohttp': '3.14.5', 'awesomeversion': '25.8.0', 'sqlalchemy': '2.1.9',
    'fnv-hash-fast': '2.0.3', 'psutil-home-assistant': '0.0.1',
}
# Exact official aiohue universal wheel, and separately reviewed lab-only
# transitive asyncio-throttle wheel. Not a new Core/product requirement.
HUE_WHEELS = {
    'aiohue': ('4.9.3', '58b8ead958f3d2f0dc62da88b71ede1b8bbd3601cb49ec738fad1e84e0588f94'),
    'asyncio-throttle': ('1.0.2', '4d4c1eb3250f735f59ce842d8d92cd2927c008bd52008797ba030b5787c41f3b'),
}
MANIFESTS = {
    'hue': ['aiohue==4.9.3'],
    'recorder': ['SQLAlchemy==2.1.9', 'fnv-hash-fast==2.0.3', 'psutil-home-assistant==0.0.1'],
}
# Exact PyPI metadata for the selected aiohue4.9.3 wheel; known test extra not
# installed, any additional/conditional runtime requirement is HOLD.
HUE_RUNTIME = {'aiohttp', 'asyncio-throttle', 'awesomeversion'}
HUE_TEST = {x + '; extra == "test"' for x in (
    'codespell==2.4.3', 'mypy==2.4.1', 'pre-commit==4.7.0',
    'pre-commit-hooks==6.0.0', 'pylint==4.1.4', 'pytest==9.2.0',
    'pytest-asyncio==1.5.0', 'pytest-aiohttp==1.1.1', 'pytest-cov==7.1.0',
    'ruff==0.17.6', 'safety==3.7.0', 'zizmor==1.33.1',
)}

class Hold(ValueError):
    pass

def require(condition):
    if not condition:
        raise Hold()

def canonical(name):
    require(type(name) is str and bool(re.fullmatch(r'[A-Za-z0-9._-]+', name)))
    return re.sub(r'[-_.]+', '-', name).lower()

def unique_json(pairs):
    out = {}
    for key, value in pairs:
        require(key not in out)
        out[key] = value
    return out

def exact_distribution(find, name, version, *, allow_missing=False):
    values = list(find(name))
    if not values and allow_missing:
        return None
    require(len(values) == 1)
    dist = values[0]
    names = dist.metadata.get_all('Name', [])
    versions = dist.metadata.get_all('Version', [])
    require(len(names) == len(versions) == 1 and canonical(names[0]) == name
            and versions[0] == version and dist.version == version)
    return dist

def missing_only(find, load_manifest):
    """Pure closed metadata policy; callers supply authoritative exact site data."""
    required = {n: exact_distribution(find, n, v) for n, v in REQUIRED.items()}
    for domain, expected in MANIFESTS.items():
        manifest = load_manifest(required['homeassistant'], domain)
        require(type(manifest) is dict and manifest.get('domain') == domain)
        args = manifest.get('requirements')
        require(type(args) is list and all(type(x) is str for x in args)
                and len(args) == len(expected) and set(args) == set(expected))
    missing = []
    for name, (version, digest) in HUE_WHEELS.items():
        dist = exact_distribution(find, name, version, allow_missing=True)
        if dist is None:
            missing.append(f'{name}=={version} --hash=sha256:{digest}')
            continue
        reqs = dist.requires or []
        require(type(reqs) is list and all(type(x) is str for x in reqs)
                and len(reqs) == len(set(reqs)))
        require(set(reqs) == (HUE_RUNTIME | HUE_TEST if name == 'aiohue' else set()))
        requires_python = dist.metadata.get_all('Requires-Python', [])
        provides_extra = dist.metadata.get_all('Provides-Extra', [])
        require(requires_python == (['>=3.11'] if name == 'aiohue' else ['>=3.6'])
                and provides_extra == (['test'] if name == 'aiohue' else []))
    return missing

def actual_site():
    # Python3.14 establishes the venv prefix at path initialization even -S.
    # Do not evaluate user site/PYTHONPATH, import HA or use a system interpreter.
    root = Path(__file__).resolve().parents[2]
    venv = root / '.ha-webkit-env'
    require(tuple(sys.version_info[:3]) == (3, 14, 11) and sys.flags.isolated
            and sys.flags.no_site and sys.flags.dont_write_bytecode
            and Path.cwd().resolve() == root and venv.is_dir() and not venv.is_symlink()
            and Path(sys.prefix).resolve() == venv
            and Path(sys.executable).absolute() == venv / 'bin/python')
    paths = sorted({Path(sysconfig.get_path(k)).resolve() for k in ('purelib', 'platlib')})
    require(paths and all(p.is_dir() and p.is_relative_to(venv) for p in paths))
    def find(name):
        values = list(md.distributions(name=name, path=[str(p) for p in paths]))
        require(all(Path(d.locate_file('')).resolve() in paths for d in values))
        return values
    def load_manifest(core, domain):
        relative = f'homeassistant/components/{domain}/manifest.json'
        expected = Path(core.locate_file(relative)).resolve()
        found = [p / relative for p in paths if (p / relative).is_file()]
        require(len(found) == 1 and found[0].resolve() == expected
                and expected.is_relative_to(venv) and expected.stat().st_size <= 65536)
        return json.loads(expected.read_bytes(), object_pairs_hook=unique_json)
    return find, load_manifest

def main(argv):
    try:
        require(argv in (['--missing-only'], ['--verify']))
        missing = missing_only(*actual_site())
        if argv == ['--verify']:
            require(not missing)
            print('HUE_LAB_METADATA_EXACT_NOT_RUNTIME')
        else:
            # Never include discovered data, paths or unchecked requirement strings.
            for row in missing:
                print(row)
        return 0
    except (Hold, ValueError, TypeError, AttributeError, OSError, UnicodeError, KeyError):
        print('HOLD: exact isolated Hue lab metadata or pinned closure unavailable.', file=sys.stderr)
        return 1

if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
