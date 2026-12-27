# Exact prior-RED-only direct cases; no prior successful execution repeated.
ci_check record_case current-320-brain-complete 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=ee751468bf2e9c2fe0cacfe6c685c93de0052dc1cb7e7e54d557b5b85a4b0d80 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --brain-complete
ci_check record_case current-1280-brain-complete 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=ee751468bf2e9c2fe0cacfe6c685c93de0052dc1cb7e7e54d557b5b85a4b0d80 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --brain-complete
ci_check record_case current-320-zone-b-original-repeat 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=ee751468bf2e9c2fe0cacfe6c685c93de0052dc1cb7e7e54d557b5b85a4b0d80 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --zone-b-original-repeat
ci_check record_case current-320-daily-vacuum-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=ee751468bf2e9c2fe0cacfe6c685c93de0052dc1cb7e7e54d557b5b85a4b0d80 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-vacuum --current-mini-stock
ci_check record_case current-1280-daily-climate-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=ee751468bf2e9c2fe0cacfe6c685c93de0052dc1cb7e7e54d557b5b85a4b0d80 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-climate --current-mini-stock
if [[ ${completed_status[current-1280-daily-climate-current-mini-stock]:-1} == 0 ]]; then
  ci_check record_case current-1280-brain-effect-light-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=ee751468bf2e9c2fe0cacfe6c685c93de0052dc1cb7e7e54d557b5b85a4b0d80 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --brain-effect-light --current-mini-stock
else
  printf '[current-diagnostic] current-1280-brain-effect-light-current-mini-stock HOLD_DEPENDENCY: exact current shared Mini predecessor not green.\n'
fi
