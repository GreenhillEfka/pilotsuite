# V9 exact independent direct tranches. Each step stays HOLD.
case "$tranche" in
 a)
  ci_check record_case current-320-direct-afterrun-compare-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --direct-afterrun-compare --current-mini-stock
  ci_check record_case current-1280-direct-afterrun-compare-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --direct-afterrun-compare --current-mini-stock
  ci_check record_case current-1280-brain-effect-light-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --brain-effect-light --current-mini-stock
  ;;
 b)
  ci_check record_case current-1280-rule-original 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --rule-original --current-mini-stock
  ci_check record_case current-1280-scene-original 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --scene-original --current-mini-stock
  ;;
 *) exit 2 ;;
esac
