# V12 six source-selected, independent direct diagnostic cases. Each tranche stays HOLD.
case "$tranche" in
 a)
  ci_check record_case current-320-house-shared-switches 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --house-shared-switches
  ci_check record_case current-320-brain-partial-house-overview 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --brain-partial --house-overview
  ci_check record_case current-320-zone-b-condition-original 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --zone-b-condition-original
  ;;
 b)
  ci_check record_case current-320-zone-observation-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --zone-observation --current-mini-stock
  ci_check record_case current-320-zone-observation-no-profile-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --zone-observation-no-profile --current-mini-stock
  ci_check record_case current-320-zone-observation-stale-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --zone-observation-stale --current-mini-stock
  ;;
 *) exit 2 ;;
esac
