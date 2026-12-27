# V7: one causal effect-light retry, genuine configured B rule both widths, nine bounded retained components.
ci_check record_case current-1280-brain-effect-light-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --brain-effect-light --current-mini-stock
ci_check record_case current-320-zone-b-condition-original 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --zone-b-condition-original
ci_check record_case current-1280-zone-b-condition-original 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --zone-b-condition-original
ci_check record_component_phase tdz 190
ci_check record_component_phase premises 285
