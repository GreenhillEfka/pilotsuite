# V8 exact independent direct tranches. Each step stays HOLD.
case "$tranche" in
 a)
  ci_check record_case current-320-daily-climate-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-climate --current-mini-stock
  ci_check record_case current-1280-daily-vacuum-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-vacuum --current-mini-stock
  ci_check record_case current-320-light-on-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --light-on --current-mini-stock
  ci_check record_case current-1280-light-on-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --light-on --current-mini-stock
  ci_check record_case current-320-daily-fan-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-fan --current-mini-stock
  ci_check record_case current-1280-daily-fan-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-fan --current-mini-stock
  ;;
 b)
  ci_check record_case current-320-rules-scenes-current-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --rules-scenes-current --current-mini-stock
  ci_check record_case current-1280-rules-scenes-current-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --rules-scenes-current --current-mini-stock
  ci_check record_case current-1280-rule-original 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --rule-original --current-mini-stock
  ci_check record_case current-1280-scene-original 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --scene-original --current-mini-stock
  ci_check record_case current-1280-rule-original-editor 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --rule-original-editor --current-mini-stock
  ci_check record_case current-1280-scene-original-editor 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --scene-original-editor --current-mini-stock
  ;;
 *) return 2 ;;
esac
