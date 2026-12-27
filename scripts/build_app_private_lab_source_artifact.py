"""Closed canonical App source for a disposable private lab; never an image or release."""
import ast
import hashlib
from hashlib import sha1, sha256
import io
import json
from pathlib import Path
import re
import subprocess
import tarfile

ROOT = Path(__file__).absolute().parents[1]
OID = re.compile(r"[0-9a-f]{40}")
ALPHA = re.compile(r"0[.]1[.]0-alpha[.][1-9][0-9]*")
NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]*")
TOP_FILES = frozenset({
    "CHANGELOG.md", "DOCS.md", "Dockerfile", "README.md", "config.yaml",
    "icon.png", "logo.png", "requirements-aarch64.lock", "requirements-amd64.lock",
    "requirements.txt", "run.sh",
})
TOP_DIRS = frozenset({"model-bundle", "pilotsuite", "tests", "translations"})
PACKAGE = "pilotsuite/pilotsuite/"
METADATA = PACKAGE + "app_asset_identity.json"
START_INPUTS = frozenset({
    PACKAGE + "app.py", PACKAGE + "__init__.py", PACKAGE + "panel_assets.py",
    PACKAGE + "workspace_api.py", PACKAGE + "web/index.html",
    "pilotsuite/model-bundle/fetch.py",
    "pilotsuite/model-bundle/manifests/qwen2.5/1.5b",
    "pilotsuite/model-bundle/manifests/qwen3/0.6b",
    "pilotsuite/model-bundle/manifests/qwen3/4b-instruct-2507-q4_K_M",
})
MARKERS = {
    "pilotsuite/config.yaml": rb"^version:\s*(\S+)\s*$",
    PACKAGE + "__init__.py": rb'^VERSION = "([^"]+)"$',
    "pilotsuite/Dockerfile": rb'^ARG BUILD_VERSION="([^"]+)"$',
    "pilotsuite/DOCS.md": rb"^- Release: `([^`]+)`$",
}
# Reviewed source tools, not an installed Native package or runtime authority.
# Future changes to these source-checker algorithms require explicit requalification.
IDENTITY_TOOLS = {
    "scripts/app_panel_identity.py": ("9a870542f6876a58851b96ca0dd60ac9bc4addfb",
                                      "14550f04329ef43e758709dd39625a59d9b9c89925b3335ae1edd5ecb788b1e2"),
    "scripts/sync_app_panel_assets.py": ("61aec7eee805e1b5a07f163cab40d42695efbd2c",
                                        "1c443e8b2e59b395f3a21129ec204d5234d319cf2d7a966f5473651522425a1e"),
}
RECEIPT = "app-lab-source-receipt.json"


def git(root, *args, data=None):
    return subprocess.check_output(
        ["git", "--no-replace-objects", "--no-lazy-fetch", "-C", str(root), *args],
        input=data, stderr=subprocess.PIPE,
    )


def blob_id(data):
    return sha1(b"blob " + str(len(data)).encode("ascii") + b"\0" + data).hexdigest()


def exact_oid(value):
    return type(value) is str and OID.fullmatch(value) and value != "0" * 40


def tree_rows(raw):
    """Only exact canonical regular tracked App paths; reject Mac name aliases."""
    if type(raw) is not bytes or not raw.endswith(b"\0"):
        raise ValueError("Malformed App tree inventory")
    rows, spellings = {}, {}
    for entry in raw[:-1].split(b"\0"):
        info, path = entry.split(b"\t", 1)
        mode, kind, oid = info.decode("ascii").split(" ")
        name = path.decode("ascii")
        parts = name.split("/")
        if (len(parts) < 2 or parts[0] != "pilotsuite" or name in rows
                or any(not NAME.fullmatch(p) for p in parts)
                or any(p.casefold() in {"custom_components", "hacs.json", "pilotsuite_single_action"} for p in parts)
                or re.search(r"[.](?:zip|tar|tgz|gz|bz2|xz|7z|rar|whl)$", name, re.I)
                or kind != "blob" or mode not in {"100644", "100755"}
                or not exact_oid(oid)):
            raise ValueError("Noncanonical App tree member")
        if (len(parts) == 2 and parts[1] not in TOP_FILES
                or len(parts) > 2 and parts[1] not in TOP_DIRS):
            raise ValueError("Unexpected App context root member")
        for index in range(1, len(parts) + 1):
            prefix = "/".join(parts[:index])
            if spellings.setdefault(prefix.casefold(), prefix) != prefix:
                raise ValueError("App context path aliases")
        rows[name] = (mode, oid)
    if ({name.split("/")[1] for name in rows} != TOP_FILES | TOP_DIRS
            or not START_INPUTS <= rows.keys()):
        raise ValueError("Incomplete canonical App context")
    return rows


def read_blobs(root, oids):
    """One exact Git object read, never a worktree file, filter or export attribute."""
    oids = sorted(set(oids))
    if not oids or any(not exact_oid(oid) for oid in oids):
        raise ValueError("Invalid source blob inventory")
    output = git(root, "cat-file", "--batch",
                 data=("\n".join(oids) + "\n").encode("ascii"))
    result, offset = {}, 0
    for oid in oids:
        stop = output.index(b"\n", offset)
        head = output[offset:stop].decode("ascii").split(" ")
        if (len(head) != 3 or head[:2] != [oid, "blob"] or not head[2].isdigit()):
            raise ValueError("Missing or nonregular source blob")
        size = int(head[2])
        start, end = stop + 1, stop + 1 + size
        content = output[start:end]
        if len(content) != size or output[end:end + 1] != b"\n" or blob_id(content) != oid:
            raise ValueError("Source blob identity mismatch")
        result[oid] = content
        offset = end + 1
    if offset != len(output):
        raise ValueError("Unexpected source blob output")
    return result


def source_members(root, commit, tree, app_tree, version):
    """Resolve and verify all exact source identities before producing any bytes."""
    if not all(exact_oid(value) for value in (commit, tree, app_tree)) or not (
            type(version) is str and ALPHA.fullmatch(version)):
        raise ValueError("Exact source and App version required")
    if (git(root, "rev-parse", "--show-object-format") != b"sha1\n"
            or git(root, "rev-parse", "--verify", commit + "^{commit}") != (commit + "\n").encode("ascii")
            or git(root, "rev-parse", "--verify", commit + "^{tree}") != (tree + "\n").encode("ascii")
            or git(root, "ls-tree", commit, "--", "pilotsuite") != (
                "040000 tree " + app_tree + "\tpilotsuite\n").encode("ascii")):
        raise ValueError("Wrong committed App source")
    rows = tree_rows(git(root, "ls-tree", "-rz", "--full-tree", commit, "--", "pilotsuite"))
    # Bind the top-level release version to the same committed source. It is not
    # a build-context member: the archive includes exactly the App subtree.
    version_oid = git(root, "ls-tree", commit, "--", "VERSION").decode("ascii")
    match = re.fullmatch(r"100644 blob ([0-9a-f]{40})\tVERSION\n", version_oid)
    if not match:
        raise ValueError("Missing committed VERSION")
    blobs = read_blobs(root, [oid for _, oid in rows.values()] + [match[1]])
    members = {name: (mode, oid, blobs[oid]) for name, (mode, oid) in rows.items()}
    encoded_version = version.encode("ascii")
    if (blobs[match[1]] != encoded_version + b"\n"
            or any(re.findall(pattern, members[name][2], re.M) != [encoded_version]
                   for name, pattern in MARKERS.items())
            or not re.search(rb"^## \[" + re.escape(encoded_version) + rb"\] - [0-9]{4}-[0-9]{2}-[0-9]{2}$",
                             members["pilotsuite/CHANGELOG.md"][2], re.M)
            or members["pilotsuite/run.sh"][0] != "100755"):
        raise ValueError("App package version or entrypoint mismatch")
    return members


def committed_identity_tools(root, commit):
    """Read exactly two explicitly reviewed algorithms, no checkout or imports."""
    for path, (oid, _) in IDENTITY_TOOLS.items():
        listing = git(root, "ls-tree", commit, "--", path)
        if listing != ("100644 blob " + oid + "\t" + path + "\n").encode("ascii"):
            raise ValueError("Review and integrate the exact App-owned identity checker first")
    blobs = read_blobs(root, [oid for oid, _ in IDENTITY_TOOLS.values()])
    tools = {}
    for path, (oid, digest) in IDENTITY_TOOLS.items():
        raw = blobs[oid]
        if blob_id(raw) != oid or sha256(raw).hexdigest() != digest:
            raise ValueError("Unexpected committed App-owned checker bytes")
        tools[path] = raw
    return tools


def canonical_committed_metadata(tools, panel_manifest, records, workspace_source):
    """Fresh private pure-checker namespace from reviewed source, not a loaded module.

    Only the *exact pinned* helper and these five named definitions are supported.
    The rest of the historical sync script remains untouched; its top-level
    runpy/local manifest scans and Native build path must never execute here.
    """
    for path, (oid, digest) in IDENTITY_TOOLS.items():
        raw = tools.get(path)
        if type(raw) is not bytes or blob_id(raw) != oid or sha256(raw).hexdigest() != digest:
            raise ValueError("Only reviewed App-owned checker bytes may execute")
    if tools.keys() != IDENTITY_TOOLS.keys():
        raise ValueError("Unexpected App-owned checker roster")
    helper_path = "scripts/app_panel_identity.py"
    sync_path = "scripts/sync_app_panel_assets.py"
    helper = {"__name__": "_pilotsuite_private_lab_identity_helper"}
    # This helper is the reviewed V2 module with only ordinary stdlib imports;
    # no worktree/candidate module is imported, and no global cache is read.
    exec(compile(tools[helper_path], helper_path, "exec"), helper)
    manifest = helper["reviewed_panel_manifest"](panel_manifest)
    canonical = {
        "__name__": "_pilotsuite_private_lab_identity_checker",
        "ast": ast, "hashlib": hashlib, "json": json, "re": re,
        "manifest": manifest["PANEL_ASSETS"], "data_manifest": manifest["PANEL_DATA_ASSETS"],
        "data_hashes": manifest["PANEL_DATA_SHA256"], "_app_identity": helper,
    }
    names = {"app_panel_asset_identity", "app_panel_generation", "app_workspace_asset_contract",
             "app_web_asset_metadata", "verify_app_web_asset_metadata"}
    definitions = [node for node in ast.parse(tools[sync_path]).body
                   if isinstance(node, ast.FunctionDef) and node.name in names]
    if len(definitions) != len(names) or {node.name for node in definitions} != names:
        raise ValueError("Unexpected reviewed App-owned checker definitions")
    exec(compile(ast.Module(body=definitions, type_ignores=[]), sync_path, "exec"), canonical)
    return canonical["app_web_asset_metadata"](records, workspace_source)


def check_asset_identity(root, commit, members, version):
    """Reuse exact committed App-only canonical algorithms, never the Native stamp."""
    if METADATA not in members:
        raise ValueError("Final App-owned asset metadata missing; regenerate before lab export")
    tools = committed_identity_tools(root, commit)
    records = {name.removeprefix(PACKAGE + "web/"): content
               for name, (_, _, content) in members.items()
               if name.startswith(PACKAGE + "web/")}
    metadata = members[METADATA][2]
    expected = canonical_committed_metadata(
        tools, members[PACKAGE + "panel_assets.py"][2], records,
        members[PACKAGE + "workspace_api.py"][2])
    if metadata != expected:
        raise ValueError("Stale App-owned asset metadata")
    if json.loads(expected)["app_panel_generation"]["version"] != version:
        raise ValueError("App package and loaded panel versions differ")
    return sha256(metadata).hexdigest()


def encode_receipt(commit, tree, app_tree, version, members, metadata_sha):
    return (json.dumps({
        "schema": "pilotsuite-private-app-lab-source-v1",
        "source_commit": commit, "source_tree": tree, "app_tree": app_tree,
        "app_version": version, "app_asset_identity_sha256": metadata_sha,
        "platform": "linux/amd64", "build_context": "pilotsuite",
        "members": [{"path": name, "mode": mode, "blob": oid, "bytes": len(content),
                     "sha256": sha256(content).hexdigest()}
                    for name, (mode, oid, content) in sorted(members.items())],
        "native_package_included": False, "image_built": False,
        "supervisor_proof": False, "runtime_proof": False,
        "publication_authorized": False, "deployment_authorized": False,
    }, ensure_ascii=True, sort_keys=True, separators=(",", ":")) + "\n").encode("ascii")


def archive_bytes(members, receipt):
    """Deterministic uncompressed tar; no checkout, ignored files or tar attributes."""
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w", format=tarfile.USTAR_FORMAT) as tar:
        for name, (mode, _, content) in sorted({
                **members, RECEIPT: ("100644", None, receipt)}.items()):
            info = tarfile.TarInfo(name)
            info.size, info.mode = len(content), int(mode[-3:], 8)
            # Fixed uid/gid, mtime and names; payload members are regular files.
            tar.addfile(info, io.BytesIO(content))
    return out.getvalue()


def prepare_app_lab_source(root, commit, tree, app_tree, version):
    """Pure source export. Does not build an image or act on any HA/Supervisor."""
    members = source_members(root, commit, tree, app_tree, version)
    metadata_sha = check_asset_identity(root, commit, members, version)
    receipt = encode_receipt(commit, tree, app_tree, version, members, metadata_sha)
    return archive_bytes(members, receipt)


def verify_app_lab_source(raw, root, commit, tree, app_tree, version):
    """Reconstruct exact bytes; no extraction of a possibly hostile archive."""
    return type(raw) is bytes and raw == prepare_app_lab_source(root, commit, tree, app_tree, version)
