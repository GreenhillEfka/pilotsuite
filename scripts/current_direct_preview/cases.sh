# V16 exact six current Temperature witness paths; diagnostic only.
case "$tranche" in
 a)
  ci_check record_case current-320-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --current-mini-stock
  ci_check record_case current-320-brain-effect-switch-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --brain-effect-switch --current-mini-stock
  ci_check record_case current-1280-zone-label-original-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --zone-label-original --current-mini-stock
  ;;
 b)
  ci_check record_case current-1280-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --current-mini-stock
  ci_check record_case current-1280-brain-effect-switch-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --brain-effect-switch --current-mini-stock
  ci_check record_case current-1280-zone-label-save-current-mini-stock 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --zone-label-save --current-mini-stock
  ;;
 *) exit 2;;
esac
