# V20 exact current four stock-only device executions; no Hue setup, replay or normal credit.
case "$tranche" in
 a)
  ci_check record_case current-320-daily-climate-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-climate --current-mini-stock
  ci_check record_case current-1280-daily-vacuum-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-vacuum --current-mini-stock
  ;;
 b)
  ci_check record_case current-320-daily-media-brain-pause-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --daily-media-brain-pause --current-mini-stock
  ci_check record_case current-1280-light-on-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --light-on --current-mini-stock
  ;;
 *) exit 2;;
esac
