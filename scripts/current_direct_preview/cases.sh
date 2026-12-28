# V17 exact independent current auth pair and B crosslinks/repeated Original; diagnostic only.
case "$tranche" in
 a)
  ci_check record_case current-handoff-320-1280 240 env PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_native_session_handoff_browser.cjs --current-direct
  ;;
 b)
  ci_check record_case current-320-zone-b-crosslinks 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=320 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --zone-b-crosslinks
  ci_check record_case current-1280-zone-b-original-repeat 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PROBE_WIDTH=1280 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --zone-b-original-repeat
  ;;
 *) exit 2;;
esac
