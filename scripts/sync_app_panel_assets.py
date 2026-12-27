"""Build or verify the Docker-context copies of reviewed frontend modules."""
from argparse import ArgumentParser
from pathlib import Path
import runpy
import hashlib
import re
import ast
import json
import sys

root = Path(__file__).absolute().parents[1]
package = root / "pilotsuite/pilotsuite"
_app_identity = runpy.run_path(str(Path(__file__).with_name("app_panel_identity.py")))
read_regular_app_asset = _app_identity["read_regular_app_asset"]
read_app_web_assets = _app_identity["read_app_web_assets"]
_loaded_manifest = _app_identity["read_regular_app_asset_snapshot"](package / "panel_assets.py")
manifest_data = _app_identity["reviewed_panel_manifest"](_loaded_manifest[0])
manifest = manifest_data["PANEL_ASSETS"]
data_manifest = manifest_data["PANEL_DATA_ASSETS"]
data_hashes = manifest_data["PANEL_DATA_SHA256"]
source = root / "custom_components/pilotsuite_single_action"
destination = package / "web/app-panel"



def app_panel_asset_identity(records, classic_scene):
    """App-owned panel bundle digest, not a loaded-byte or runtime attestation.

    The caller supplies the exact regular-file bytes from one source/package.
    This pure checker neither reads the native tree nor interprets its stamp.
    The full App image/source identity and runtime acceptance are separate.
    """
    names = set(manifest) | set(data_manifest)
    if (set(manifest) & set(data_manifest) or set(data_manifest) != set(data_hashes)
            or type(records) is not dict or set(records) != names
            or any(type(content) is not bytes or not content for content in records.values())):
        raise ValueError("Unexpected App panel asset inventory")
    for name, expected in data_hashes.items():
        if hashlib.sha256(records[name]).hexdigest() != expected:
            raise ValueError(f"Unexpected App static data asset checksum: {name}")
    scene = records["brain-scene-v5.js"]
    export = b"\nexport {BrainScene,brainZoneColors};\n"
    if (type(classic_scene) is not bytes or not classic_scene
            or not scene.endswith(export) or scene.count(export) != 1
            or classic_scene != scene[:-len(export)]):
        raise ValueError("Missing or stale App classic Brain renderer")
    files = {f"app-panel/{name}": content for name, content in records.items()}
    files["brain-scene.js"] = classic_scene
    digest = hashlib.sha256(b"PilotSuite App panel assets v1\0")
    for name, content in sorted(files.items()):
        digest.update(name.encode("utf-8") + b"\0" + str(len(content)).encode() + b"\0" + content)
    return digest.hexdigest()


# App-local generation is intentionally separate from the complete file manifest.
APP_PANEL_BUILD_MARKER = _app_identity["APP_PANEL_BUILD_MARKER"]
APP_PANEL_BUILD_PATHS = _app_identity["APP_PANEL_BUILD_PATHS"]


def app_panel_generation(records, *, require_current=True):
    panel = {name.removeprefix("app-panel/"): content for name, content in records.items()
             if name.startswith("app-panel/")}
    app_panel_asset_identity(panel, records["brain-scene.js"])
    return _app_identity["app_panel_generation"](records, require_current=require_current)


def app_workspace_asset_contract(workspace_source):
    """Read the exact existing App workspace route contract without importing HA."""
    tree = ast.parse(workspace_source)
    stores = [node for node in ast.walk(tree) if isinstance(node, ast.Name)
              and node.id == "ASSETS" and isinstance(node.ctx, ast.Store)]
    assignments = [node for node in tree.body if isinstance(node, ast.Assign)
                   and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name)
                   and node.targets[0].id == "ASSETS"]
    if len(stores) != 1 or len(assignments) != 1:
        raise ValueError("Unexpected App workspace asset declaration")
    assets = ast.literal_eval(assignments[0].value)
    if (type(assets) is not tuple or not assets
            or any(type(name) is not str or not re.fullmatch(r"[a-z0-9_-]+[.](?:js|css)", name)
                   for name in assets)
            or len(set(assets)) != len(assets)):
        raise ValueError("Unexpected App workspace asset inventory")
    functions = [node for node in tree.body if isinstance(node, ast.FunctionDef)
                 and node.name == "register_workspace"]
    if len(functions) != 1:
        raise ValueError("Missing App workspace asset routes")
    prefix = "/assets/{name:"
    routes = [node.args[0].value for node in ast.walk(functions[0])
              if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
              and node.func.attr == "add_get" and len(node.args) >= 2
              and isinstance(node.args[0], ast.Constant)
              and isinstance(node.args[0].value, str)
              and node.args[0].value.startswith(prefix)
              and isinstance(node.args[1], ast.Name) and node.args[1].id == "asset"]
    if len(routes) != 1 or not routes[0].endswith("}"):
        raise ValueError("Unexpected App workspace asset route")
    pattern = routes[0][len(prefix):-1]
    try:
        covered = pattern and all(re.fullmatch(pattern, name) is not None for name in assets)
    except re.error:
        covered = False
    if not covered:
        raise ValueError("App workspace asset route does not cover its inventory")
    return tuple(sorted(assets)), pattern


def app_web_asset_metadata(records, workspace_source):
    """Canonical identity of App-owned packaged web bytes, not runtime authority.

    The caller supplies the complete regular-file web inventory. The already
    reviewed panel/data allowlists remain closed. The workspace route contract
    also has to admit each stock helper; no missing workspace asset or
    unregistered stock helper can be silently stamped. Other packaged web files are hashed, not newly served.
    The metadata file belongs outside web/ to avoid self-reference.
    """
    if (type(records) is not dict or not records
            or any(type(name) is not str
                   or any(not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]*", part)
                          for part in name.split("/"))
                   or type(content) is not bytes
                   for name, content in records.items())
            or len({name.casefold() for name in records}) != len(records)):
        raise ValueError("Unexpected App web asset inventory")
    assets, pattern = app_workspace_asset_contract(workspace_source)
    required_workspace = {"workspace.js", "workspace-model.js", "workspace.css", "appearance.js"}
    if not required_workspace <= set(assets):
        raise ValueError("Missing canonical App workspace entry")
    required = set(assets) | {"index.html", "styles.css", "brain-scene.js"}
    if not required <= set(records):
        raise ValueError("Missing App web asset")
    helpers = {name for name in records if re.fullmatch(r"stock-[a-z0-9_-]+[.]js", name)}
    if helpers - set(assets):
        raise ValueError("Unregistered App stock helper: " + ", ".join(sorted(helpers - set(assets))))
    panel = {name.removeprefix("app-panel/"): content for name, content in records.items()
             if name.startswith("app-panel/")}
    panel_digest = app_panel_asset_identity(panel, records["brain-scene.js"])
    body = {
        "schema": "pilotsuite-app-web-assets-v1",
        "workspace_assets": list(assets),
        "workspace_route_pattern": pattern,
        "workspace_source_sha256": hashlib.sha256(workspace_source if type(workspace_source) is bytes
                                                    else workspace_source.encode("utf-8")).hexdigest(),
        "panel_sha256": panel_digest,
        "app_panel_generation": app_panel_generation(records),
        "files": [{"path": name, "bytes": len(content), "sha256": hashlib.sha256(content).hexdigest()}
                  for name, content in sorted(records.items())],
    }

    def canonical(value):
        return json.dumps(value, ensure_ascii=True, sort_keys=True, separators=(",", ":")).encode("ascii")

    body["sha256"] = hashlib.sha256(b"PilotSuite App web asset manifest v1\0" + canonical(body)).hexdigest()
    return canonical(body) + b"\n"


def verify_app_web_asset_metadata(metadata, records, workspace_source):
    """Require the complete canonical bytes, including every path and hash."""
    return type(metadata) is bytes and metadata == app_web_asset_metadata(records, workspace_source)


def check_workspace_theme(check):
    """The App CSS is authoritative; native copies only these scoped tokens."""
    css = (package / "web/workspace.css").read_text(encoding="utf-8")
    block = css.split("/* BEGIN PILOT_THEME_TOKENS", 1)[1].split("*/", 1)[1].split(
        "/* END PILOT_THEME_TOKENS */", 1)[0]
    rules = re.findall(r"(:root(?:\[data-ps-theme=dark\])?|#ps-native-workspace)\s*\{([^{}]*)\}", block)
    if [selector for selector, _ in rules] != [
        ":root", ":root[data-ps-theme=dark]", ":root", ":root[data-ps-theme=dark]", "#ps-native-workspace"
    ]:
        raise SystemExit("Unexpected shared theme token rules")
    # Standalone styles.css consumers cannot inherit the workspace document.
    # Project the four root declarations exactly, including CSS-only system
    # fallback until appearance.js applies the existing explicit preference.
    root_rules = [selector + " {" + declarations.strip() + "}" for selector, declarations in rules[:-1]]
    fallback = [":root:not([data-ps-theme]) {" + declarations.strip() + "}"
                for selector, declarations in rules[:-1] if selector.endswith("=dark]")]
    standalone = "\n".join(root_rules + ["@media(prefers-color-scheme:dark){" + "".join(fallback) + "}"])
    styles = package / "web/styles.css"
    prefix = "/* BEGIN GENERATED STANDALONE THEME — workspace.css is canonical. */\n"
    suffix = "/* END GENERATED STANDALONE THEME */"
    text = styles.read_text(encoding="utf-8")
    before, _, remaining = text.partition(prefix)
    old, _, after = remaining.partition(suffix)
    if not remaining or not after:
        raise SystemExit("Missing standalone theme markers")
    if old != standalone + "\n":
        if check:
            raise SystemExit("Standalone theme differs from canonical App tokens")
        styles.write_text(before + prefix + standalone + "\n" + suffix + after, encoding="utf-8")
    native = []
    for selector, declarations in rules:
        declarations = declarations.strip()
        if selector == "#ps-native-workspace":
            # App inset/width aliases are not native panel geometry.
            declarations = declarations.replace("--ps-native-inset:0;--ps-native-max-width:100%;", "").rstrip()
            declarations += ("background:linear-gradient(90deg,var(--ps-accent),var(--ps-brand-violet)) "
                             "top/100% 2px no-repeat,var(--ps-bg);border-radius:var(--ps-radius-panel);")
        target = ':host([data-ps-native-theme="dark"])' if selector.endswith("=dark]") else ":host([data-ps-native-theme])"
        native.append(target + "{" + declarations + "}")
    generated = "".join(native)
    source_text = (source / "zone.js").read_text(encoding="utf-8")
    if f"const PILOT_WORKSPACE_THEME=`{generated}`;" not in source_text:
        raise SystemExit("Native workspace theme differs from canonical App tokens")
    return generated


def check_entity_glyphs():
    # Keep one canonical pure presentation contract while preserving the
    # script/module entrypoints and avoiding another runtime network request.
    canonical=(root / "scripts/entity_glyphs_shared.js").read_text(encoding="utf-8")
    for name in ("zone.js", "native_brain.js"):
        text=(source / name).read_text(encoding="utf-8")
        start="// BEGIN SHARED ENTITY GLYPHS\n"; end="// END SHARED ENTITY GLYPHS\n"
        if text.count(start)!=1 or text.count(end)!=1 or text.split(start,1)[1].split(end,1)[0]!=canonical:
            raise SystemExit(f"Shared entity glyph contract differs: {name}")


def main():
    parser = ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--app-identity", action="store_true",
                      help="Print canonical App-only asset metadata; never write a file")
    mode.add_argument("--check-app-identity", action="store_true",
                      help="Verify packaged App-only metadata; never read native source")
    args = parser.parse_args()
    if args.app_identity or args.check_app_identity:
        try:
            def compute(docs, records):
                if _app_identity["reviewed_panel_manifest"](docs["panel_assets.py"]) != manifest_data:
                    raise ValueError("Changed App panel manifest")
                expected = app_web_asset_metadata(records, docs["workspace_api.py"])
                version = re.findall(rb'^VERSION = "([^"]+)"$', docs["__init__.py"], re.M)
                if version != [json.loads(expected)["app_panel_generation"]["version"].encode("ascii")]:
                    raise ValueError("App package version differs from panel generation")
                if args.check_app_identity and docs["app_asset_identity.json"] != expected:
                    raise ValueError("Stale App web asset metadata")
                return expected, len(records)
            expected, count = _app_identity["stable_app_identity_snapshot"](
                package, _loaded_manifest, compute, check_metadata=args.check_app_identity)
            # Publish the local diagnostic only after both complete observations
            # and all ancestor descriptors have been checked.
            if args.app_identity:
                sys.stdout.buffer.write(expected)
            else:
                print(f"Verified {count} App-owned packaged web assets (exact bytes).")
        except (OSError, ValueError, SyntaxError, TypeError) as error:
            raise SystemExit(f"App-only asset identity not confirmed: {error}") from None
        return
    check = args.check
    from sync_native_build_identity import sync as sync_build_identity
    from sync_hermes_native_transport import check as check_hermes_transport
    check_hermes_transport()
    native_projection = sync_build_identity(True)
    check_workspace_theme(check)
    check_entity_glyphs()
    # The classic standalone Brain/Chat script is another exact projection
    # of the same renderer, with only the final module export removed.
    # Check before the expensive suites and never accept a divergent copy.
    native_scene = (source / "shared_brain_scene.js").read_bytes()
    export = b"\nexport {BrainScene,brainZoneColors};\n"
    if not native_scene.endswith(export) or native_scene.count(export) != 1:
        raise SystemExit("Unexpected canonical Brain renderer export")
    classic_scene = package / "web/brain-scene.js"
    expected_scene = native_scene[:-len(export)]
    actual_scene = classic_scene.read_bytes() if classic_scene.exists() else None
    if actual_scene != expected_scene:
        if check or actual_scene is not None:
            raise SystemExit("Missing or stale classic Brain renderer")
        classic_scene.write_bytes(expected_scene)
    if not check:
        destination.mkdir(parents=True, exist_ok=True)
    metadata = set(path.name for path in destination.iterdir()) if destination.exists() else set()
    if set(manifest) & set(data_manifest) or set(data_manifest) != set(data_hashes):
        raise SystemExit("Overlapping/incomplete frontend data manifest")
    expected = set(manifest) | set(data_manifest)
    if metadata-expected:
        raise SystemExit(f"Unlisted files: {sorted(metadata-expected)}")
    for name, original in manifest.items():
        path = destination / name
        content = (native_projection[Path("pilotsuite/pilotsuite/web/app-panel/zone-v27.js")].decode("utf-8")
                   if name == "zone-v27.js" else (source / original).read_text(encoding="utf-8").replace(
                       "import('/pilotsuite-single-action/", "import('./"))
        actual = path.read_text(encoding="utf-8") if path.exists() else None
        if actual == content:
            continue
        if check or actual is not None:
            raise SystemExit(f"Missing or stale packaged module: {name}")
        path.write_text(content, encoding="utf-8")
    for name, original in data_manifest.items():
        path = destination / name
        content = (source / original).read_bytes()
        if hashlib.sha256(content).hexdigest() != data_hashes[name]:
            raise SystemExit(f"Unexpected canonical data asset checksum: {name}")
        actual = path.read_bytes() if path.exists() else None
        if actual == content:
            continue
        if check or actual is not None:
            raise SystemExit(f"Missing or stale packaged data asset: {name}")
        with path.open("xb") as target:
            target.write(content)
    print(f"Verified {len(manifest)} App frontend modules.")
    print(f"Verified {len(data_manifest)} App static data assets (exact bytes).")


if __name__ == "__main__":
    main()
