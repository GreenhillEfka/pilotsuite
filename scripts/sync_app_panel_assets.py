"""Build or verify the Docker-context copies of reviewed frontend modules."""
from argparse import ArgumentParser
from pathlib import Path
import runpy
import hashlib
import re

root = Path(__file__).resolve().parents[1]
package = root / "pilotsuite/pilotsuite"
manifest_data = runpy.run_path(str(package / "panel_assets.py"))
manifest = manifest_data["PANEL_ASSETS"]
data_manifest = manifest_data["PANEL_DATA_ASSETS"]
data_hashes = manifest_data["PANEL_DATA_SHA256"]
source = root / "custom_components/pilotsuite_single_action"
destination = package / "web/app-panel"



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
    parser.add_argument("--check", action="store_true")
    check = parser.parse_args().check
    from sync_native_build_identity import sync as sync_build_identity
    from sync_hermes_native_transport import check as check_hermes_transport
    check_hermes_transport()
    sync_build_identity(True)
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
        content = (source / original).read_text(encoding="utf-8").replace(
            "import('/pilotsuite-single-action/", "import('./")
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
