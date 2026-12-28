"""Pure App asset projection and no-follow local source snapshot helpers."""
import ast
from contextlib import contextmanager
import hashlib
import os
from pathlib import Path
import re
import stat

APP_PANEL_BUILD_MARKER = re.compile(
    rb'^([ ]*const PS_APP_PANEL_BUILD=Object\.freeze\(\{"version":"(0\.1\.0-alpha\.[1-9][0-9]*)","generation":")([a-f0-9]{64})("\}\);)$',
    re.M)
APP_PANEL_BUILD_PATHS = ("workspace-model.js", "app-panel/zone-v27.js")
APP_ZONE_RECEIPT = b"  static loadedAppPackageIdentity(){return PS_APP_PANEL_BUILD;}\n"
LEGACY_ZONE_RECEIPT = b"  static loadedPackageIdentity(){return PS_NATIVE_BUILD;}\n"
MODEL_EXPORT = b"const api=Object.freeze({nativeBuild:PS_NATIVE_BUILD,appPanelBuild:PS_APP_PANEL_BUILD,"
NATIVE_ZONE_MARKER = re.compile(rb'^const PS_NATIVE_BUILD=Object\.freeze\(\{"version":"[0-9.]+","protocol":[0-9]+,"backend":"[a-f0-9]{64}","frontend":"[a-f0-9]{64}"\}\);$', re.M)
NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]*")


def reviewed_panel_manifest(raw):
    """Only the existing three closed literal declarations; never execute them."""
    if type(raw) is not bytes:
        raise ValueError("Invalid App panel manifest")
    body = ast.parse(raw).body
    if (body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant)
            and type(body[0].value.value) is str):
        body = body[1:]
    names = {"PANEL_ASSETS", "PANEL_DATA_ASSETS", "PANEL_DATA_SHA256"}
    result = {}
    for node in body:
        if (not isinstance(node, ast.Assign) or len(node.targets) != 1
                or not isinstance(node.targets[0], ast.Name) or node.targets[0].id not in names
                or node.targets[0].id in result or not isinstance(node.value, ast.Dict)):
            raise ValueError("Invalid App panel manifest")
        value = ast.literal_eval(node.value)
        if (type(value) is not dict or len(value) != len(node.value.keys)
                or any(type(k) is not str or type(v) is not str or not NAME.fullmatch(k)
                       for k, v in value.items())):
            raise ValueError("Invalid App panel manifest")
        result[node.targets[0].id] = value
    if set(result) != names:
        raise ValueError("Invalid App panel manifest")
    modules, data, hashes = (result[k] for k in ("PANEL_ASSETS", "PANEL_DATA_ASSETS", "PANEL_DATA_SHA256"))
    if (not modules or not data or set(modules) & set(data) or set(data) != set(hashes)
            or any(not NAME.fullmatch(value) for value in (*modules.values(), *data.values()))
            or any(not re.fullmatch(r"[a-f0-9]{64}", value) for value in hashes.values())):
        raise ValueError("Invalid App panel manifest")
    return result


def stamp(info):
    return (info.st_dev, info.st_ino, info.st_mode, info.st_size,
            info.st_mtime_ns, info.st_ctime_ns, info.st_nlink)


def _flags(directory):
    return (os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
            | (os.O_DIRECTORY if directory else 0))


def _open_at(parent, name, directory):
    before = os.stat(name, dir_fd=parent, follow_symlinks=False)
    if not (stat.S_ISDIR(before.st_mode) if directory else stat.S_ISREG(before.st_mode)):
        raise ValueError("Non-regular App package path")
    saved = stamp(before)
    fd = os.open(name, _flags(directory), dir_fd=parent)
    try:
        _same_at(parent, name, fd, saved)
    except BaseException:
        os.close(fd)
        raise
    return fd, saved


def _same_at(parent, name, fd, saved):
    if (stamp(os.fstat(fd)) != saved
            or stamp(os.stat(name, dir_fd=parent, follow_symlinks=False)) != saved):
        raise ValueError("Changed or replaced App package path during read")


@contextmanager
def _directory_chain(path):
    absolute = Path(path).absolute()
    if not absolute.is_absolute() or any(name in (".", "..") for name in absolute.parts[1:]):
        raise ValueError("Invalid App package path")
    # Open every ancestor by descriptor, including the root. No resolution
    # through a symlink is allowed, and a moved/restored directory changes a stamp.
    fd = os.open(absolute.anchor, _flags(True))
    chain = [(None, absolute.anchor, fd, stamp(os.fstat(fd)))]
    try:
        for name in absolute.parts[1:]:
            parent = chain[-1][2]
            child, saved = _open_at(parent, name, True)
            chain.append((parent, name, child, saved))
        yield chain[-1][2], tuple((name, saved) for _, name, _, saved in chain)
        for parent, name, fd, saved in reversed(chain):
            _same_at(parent, name, fd, saved)
    finally:
        for _, _, fd, _ in reversed(chain):
            os.close(fd)


def _read_at(parent, name):
    fd, saved = _open_at(parent, name, False)
    try:
        size = saved[3]
        chunks = []
        offset = 0
        while offset < size:
            data = os.pread(fd, min(size - offset, 1024 * 1024), offset)
            if not data:
                raise ValueError("Truncated App package file")
            chunks.append(data)
            offset += len(data)
        if os.pread(fd, 1, size):
            raise ValueError("Grown App package file")
        _same_at(parent, name, fd, saved)
        return b"".join(chunks), saved
    finally:
        os.close(fd)


def _walk_at(parent, name):
    fd, saved = _open_at(parent, name, True)
    try:
        files, stamps = {}, {"": saved}

        def walk(directory, prefix):
            initial = stamp(os.fstat(directory))
            for child in sorted(os.listdir(directory)):
                if not NAME.fullmatch(child):
                    raise ValueError("Invalid App package path")
                relative = prefix + child
                state = os.stat(child, dir_fd=directory, follow_symlinks=False)
                if stat.S_ISDIR(state.st_mode):
                    nested, expected = _open_at(directory, child, True)
                    try:
                        stamps[relative + "/"] = expected
                        walk(nested, relative + "/")
                        _same_at(directory, child, nested, expected)
                    finally:
                        os.close(nested)
                elif stat.S_ISREG(state.st_mode):
                    files[relative], stamps[relative] = _read_at(directory, child)
                else:
                    raise ValueError("Non-regular App web asset")
            if stamp(os.fstat(directory)) != initial:
                raise ValueError("Changed App web directory during read")

        walk(fd, "")
        _same_at(parent, name, fd, saved)
        return files, stamps
    finally:
        os.close(fd)


def read_regular_app_asset_snapshot(path):
    path = Path(path)
    with _directory_chain(path.parent) as (parent, ancestors):
        first = _read_at(parent, path.name)
        if _read_at(parent, path.name) != first:
            raise ValueError("Changed or replaced App package file during read")
        return first[0], (ancestors, first[1])


def read_regular_app_asset(path):
    return read_regular_app_asset_snapshot(path)[0]


def read_app_web_assets(web_dir):
    path = Path(web_dir)
    with _directory_chain(path.parent) as (parent, _):
        first = _walk_at(parent, path.name)
        if _walk_at(parent, path.name) != first:
            raise ValueError("Changed or replaced App web assets during read")
        return first[0]


def stable_app_identity_snapshot(package, loaded_manifest, compute, *, check_metadata):
    """Compute from one bracketed regular-file snapshot; reject every observed swap."""
    names = ("panel_assets.py", "workspace_api.py", "__init__.py")
    if check_metadata:
        names += ("app_asset_identity.json",)
    with _directory_chain(package) as (parent, ancestors):
        def scan():
            docs = {name: _read_at(parent, name) for name in names}
            web = _walk_at(parent, "web")
            return docs, web
        first = scan()
        manifest_raw, manifest_stamp = first[0]["panel_assets.py"]
        if (manifest_raw, (ancestors, manifest_stamp)) != loaded_manifest:
            raise ValueError("Replaced App panel manifest before web scan")
        value = compute({name: row[0] for name, row in first[0].items()}, first[1][0])
        if scan() != first:
            raise ValueError("Replaced App panel manifest or web assets during scan")
        return value


def _marker(content):
    matches = list(APP_PANEL_BUILD_MARKER.finditer(content))
    if len(matches) != 1 or content.count(b"const PS_APP_PANEL_BUILD=") != 1:
        raise ValueError("Missing or ambiguous App panel generation marker")
    return matches[0]


def app_panel_generation(records, *, require_current=True):
    """Hash exact App bytes, normalizing only each own generation value."""
    paths = {name: content for name, content in records.items() if name.startswith("app-panel/")}
    paths["brain-scene.js"] = records["brain-scene.js"]
    paths["workspace-model.js"] = records["workspace-model.js"]
    if (paths["workspace-model.js"].count(MODEL_EXPORT) != 1
            or paths["app-panel/zone-v27.js"].count(APP_ZONE_RECEIPT) != 1):
        raise ValueError("Missing or ambiguous App panel generation export")
    versions, observed = [], []
    for path in APP_PANEL_BUILD_PATHS:
        content = paths[path]
        match = _marker(content)
        versions.append(match[2].decode("ascii"))
        observed.append(match[3].decode("ascii"))
        paths[path] = content[:match.start(3)] + b"0" * 64 + content[match.end(3):]
    if len(set(versions)) != 1:
        raise ValueError("App panel generation version mismatch")
    digest = hashlib.sha256(b"PilotSuite App loaded panel generation v1\0")
    for path, content in sorted(paths.items()):
        digest.update(path.encode("utf-8") + b"\0" + str(len(content)).encode() + b"\0" + content)
    result = {"version": versions[0], "generation": digest.hexdigest()}
    if require_current and observed != [result["generation"]] * len(APP_PANEL_BUILD_PATHS):
        raise ValueError("Stale App panel generation")
    return result


def regenerate_app_panel_markers(records, version):
    """Return exact own App records with two freshly derived markers; no writes."""
    if type(version) is not str or not re.fullmatch(r"0\.1\.0-alpha\.[1-9][0-9]*", version):
        raise ValueError("Invalid App panel generation version")
    result = dict(records)
    for path in APP_PANEL_BUILD_PATHS:
        content = result[path]
        match = _marker(content)
        result[path] = content[:match.start(2)] + version.encode("ascii") + content[match.end(2):]
    build = app_panel_generation(result, require_current=False)
    for path in APP_PANEL_BUILD_PATHS:
        content = result[path]
        match = _marker(content)
        result[path] = content[:match.start(3)] + build["generation"].encode("ascii") + content[match.end(3):]
    if app_panel_generation(result) != build:
        raise ValueError("Unstable App panel generation")
    return result


def project_decorated_app_panel(native_zone, app_model, app_zone, records, version=None):
    """After the legacy canonical transform, admit only the two exact App additions.

    This is not a native build input or native ZIP release permission.
    Historical plain App files retain exactly the old projection.
    """
    canonical = native_zone.replace(b"import('/pilotsuite-single-action/", b"import('./")
    if (b"PS_APP_PANEL_BUILD" in native_zone or APP_ZONE_RECEIPT in native_zone):
        raise ValueError("App marker in native producer")
    active = any(b"PS_APP_PANEL_BUILD" in value or APP_ZONE_RECEIPT in value
                 for value in (app_model, app_zone))
    if not active:
        return app_model, canonical
    own = _marker(app_model)
    old_zone_marker = _marker(app_zone)
    if own[2] != old_zone_marker[2]:
        raise ValueError("App panel generation version mismatch")
    if version is None:
        version = own[2].decode("ascii")
    if canonical.count(LEGACY_ZONE_RECEIPT) != 1 or len(NATIVE_ZONE_MARKER.findall(canonical)) != 1:
        raise ValueError("Missing or ambiguous canonical App zone insertion point")
    marker = old_zone_marker[0]
    zone = NATIVE_ZONE_MARKER.sub(lambda m: m[0] + b"\n" + marker, canonical, count=1)
    zone = zone.replace(LEGACY_ZONE_RECEIPT, LEGACY_ZONE_RECEIPT + APP_ZONE_RECEIPT, 1)
    projected = regenerate_app_panel_markers(
        {**records, "workspace-model.js": app_model, "app-panel/zone-v27.js": zone}, version)
    return projected["workspace-model.js"], projected["app-panel/zone-v27.js"]
