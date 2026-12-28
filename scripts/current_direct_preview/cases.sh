# V14 exactly four corrected House fixture diagnostic cases. Each tranche stays HOLD.
case "$tranche" in
 a)
  ci_check record_case current-320-brain-complete-house-overview 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --brain-complete --house-overview
  ci_check record_case current-320-brain-partial-house-overview 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --brain-partial --house-overview
  ;;
 b)
  ci_check record_case current-1280-brain-complete-house-overview 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --brain-complete --house-overview
  ci_check record_case current-1280-brain-partial-house-overview 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --brain-partial --house-overview
  ;;
 *) exit 2;;
esac
