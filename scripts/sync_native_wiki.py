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


def check_release_reader():
    # Project one reviewed reader into already-loaded scripts/styles. There is
    # no extra HTTP request, and the original notes remain the only data source.
    native = ROOT / "custom_components/pilotsuite_single_action/native_wiki.js"
    web = ROOT / "pilotsuite/pilotsuite/web"
    projections = [
        ("wiki_release_reader_shared.js", "// BEGIN SHARED WIKI RELEASE READER\n",
         "// END SHARED WIKI RELEASE READER\n", [native, web / "appearance.js"]),
        ("wiki_release_reader_shared.css", "/* BEGIN SHARED WIKI RELEASE STYLE */\n",
         "/* END SHARED WIKI RELEASE STYLE */\n", [native, web / "styles.css"]),
    ]
    for canonical, start, end, files in projections:
        source = (ROOT / "scripts" / canonical).read_text(encoding="utf-8")
        for path in files:
            text = path.read_text(encoding="utf-8")
            if text.count(start) != 1 or text.count(end) != 1 or text.split(start, 1)[1].split(end, 1)[0] != source:
                raise SystemExit(f"Shared release reader projection differs: {path.relative_to(ROOT)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="compare exact bytes; never write files")
    args = parser.parse_args()
    check_release_reader()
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
