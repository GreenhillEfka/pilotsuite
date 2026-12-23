"""Generate or check the companion's static Wiki from the canonical App."""
import argparse
import json
from pathlib import Path
import re
import tempfile

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "custom_components" / "pilotsuite_single_action" / "project_wiki.json"


def export(root=ROOT):
    app = root / "pilotsuite" / "pilotsuite"
    edition = re.search(r'^PROJECT_WIKI_TARGET = "([^"]+)"$',
                        (app / "workspace_api.py").read_text(encoding="utf-8"), re.M)[1]
    html = (app / "web" / "project-wiki.html").read_text(encoding="utf-8")
    changelog = (root / "CHANGELOG.md").read_text(encoding="utf-8")
    return (json.dumps({"edition": edition, "html": html, "changelog": changelog},
                       ensure_ascii=False) + "\n").encode("utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="compare exact bytes; never write files")
    args = parser.parse_args()
    rendered = export()
    previous = OUTPUT.read_bytes() if OUTPUT.exists() else None
    if args.check:
        if previous != rendered:
            parser.exit(1, "Native project Wiki missing or stale; run scripts/sync_native_wiki.py.\n")
        print("Verified native project Wiki (exact bytes).")
        return
    if previous != rendered:
        if previous is not None:
            with tempfile.NamedTemporaryFile(dir=OUTPUT.parent, prefix=OUTPUT.name + ".",
                                             suffix=".bak", delete=False) as backup:
                backup.write(previous)
        OUTPUT.write_bytes(rendered)


if __name__ == "__main__":
    main()
