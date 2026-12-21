"""Generate the companion's static project Wiki from the app's canonical edition."""
import json
from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]
app = root / 'pilotsuite' / 'pilotsuite'
edition = re.search(r'^PROJECT_WIKI_TARGET = "([^"]+)"$',
                    (app / 'workspace_api.py').read_text(encoding='utf-8'), re.M)[1]
html = (app / 'web' / 'project-wiki.html').read_text(encoding='utf-8')
output = root / 'custom_components' / 'pilotsuite_single_action' / 'project_wiki.json'
output.write_text(json.dumps({'edition': edition, 'html': html}, ensure_ascii=False) + '\n', encoding='utf-8')
