"""Build or verify the Docker-context copies of reviewed frontend modules."""
from argparse import ArgumentParser
from pathlib import Path
import runpy

root = Path(__file__).resolve().parents[1]
package = root / "pilotsuite/pilotsuite"
manifest = runpy.run_path(str(package / "panel_assets.py"))["PANEL_ASSETS"]
source = root / "custom_components/pilotsuite_single_action"
destination = package / "web/app-panel"


def main():
    parser = ArgumentParser()
    parser.add_argument("--check", action="store_true")
    check = parser.parse_args().check
    if not check:
        destination.mkdir(parents=True, exist_ok=True)
    metadata = set(path.name for path in destination.iterdir()) if destination.exists() else set()
    if metadata-set(manifest):
        raise SystemExit(f"Unlisted files: {sorted(metadata-set(manifest))}")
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
    print(f"Verified {len(manifest)} App frontend modules.")


if __name__ == "__main__":
    main()
