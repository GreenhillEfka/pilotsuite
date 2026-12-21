#!/usr/bin/env bash
# Synthetic cross-strand preflight. It performs no household QA or install.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PILOTSUITE_PLAYWRIGHT:?provide installed Playwright module}"
: "${PILOTSUITE_WEBKIT_PATH:?provide installed WebKit executable}"
export PILOTSUITE_BROWSER_ENGINE=webkit PYTHONDONTWRITEBYTECODE=1
export PYTHONPATH="pilotsuite${PYTHONPATH:+:$PYTHONPATH}"
python -B scripts/validate.py
python -B scripts/generate_swagger_notes.py --check
for pattern in 'test_afterrun*.py' test_habitus_recorder_review_source.py \
    test_native_zone_label_edit.py '*managed_scene*.py' '*http*light*.py' test_swagger_api.py; do
  python -B -m unittest discover -s pilotsuite/tests -p "$pattern"
done
for test in test_zone_r5_scope_fixture test_native_light_undo_ui \
    test_native_afterrun_junction_browser test_native_zone_membership_settings_browser \
    test_native_habitus_draft_junction_browser test_project_wiki_browser test_swagger_browser; do
  node "scripts/$test.cjs"
done
echo 'Synthetic cross-strand preflight passed. Core / household acceptance remains separate.'
