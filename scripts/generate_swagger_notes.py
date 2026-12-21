"""Synchronize reviewed REST descriptions from docs/API.md; never register routes."""
import argparse
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
DOC = ROOT / "docs/API.md"
OUTPUT = ROOT / "pilotsuite/pilotsuite/swagger_notes.json"
METHODS = re.compile(r"\b(GET|POST|PUT|PATCH|DELETE)\b")
PATH = re.compile(r"`(/api/[a-zA-Z0-9_{}./-]+)`")


def export():
    notes = {}
    for line in DOC.read_text().splitlines():
        if not line.startswith("|"):
            continue
        columns = line.split("|")
        if len(columns) < 5:
            continue
        methods, routes, text = columns[1:4]
        if not text.strip():
            continue
        for method in set(METHODS.findall(methods)):
            for route in set(PATH.findall(routes)):
                # Preserve all distinct documented conditions for entries
                # repeated in a later section; exact live route is the join.
                values = notes.setdefault(method + " " + route, [])
                if text.strip() not in values:
                    values.append(text.strip())
    return json.dumps(notes, ensure_ascii=False, sort_keys=True, indent=2) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    rendered = export()
    if args.check:
        if OUTPUT.read_text() != rendered:
            raise SystemExit("REST reference notes stale. Run scripts/generate_swagger_notes.py.")
    else:
        OUTPUT.write_text(rendered)
