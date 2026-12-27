# V10 exact independent direct tranches. Each step stays HOLD.
case "$tranche" in
 a)
  ci_check record_case current-320-daily-media-zone-pause-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-media-zone-pause --current-mini-stock
  ci_check record_case current-320-daily-media-zone-play-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-media-zone-play --current-mini-stock
  ci_check record_case current-1280-daily-media-zone-pause-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-media-zone-pause --current-mini-stock
  ci_check record_case current-1280-daily-media-zone-play-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-media-zone-play --current-mini-stock
  ci_check record_case current-320-direct-role-revocation-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --direct-role-revocation --current-mini-stock
  ;;
 b)
  ci_check record_case current-320-daily-media-brain-pause-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-media-brain-pause --current-mini-stock
  ci_check record_case current-320-daily-media-brain-play-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-media-brain-play --current-mini-stock
  ci_check record_case current-1280-daily-media-brain-pause-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-media-brain-pause --current-mini-stock
  ci_check record_case current-1280-daily-media-brain-play-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-media-brain-play --current-mini-stock
  ci_check record_case current-1280-direct-role-revocation-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --direct-role-revocation --current-mini-stock
  ;;
 *) exit 2 ;;
esac
