# V19 exact three supplemental isolated Hue diagnostic executions only.
case "$tranche" in
 a)
  ci_check record_case supplemental-hue-320-scene-hue-activate 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 PROBE_WIDTH=320 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --scene-hue-activate --current-mini-stock
  ci_check record_case supplemental-hue-1280-hue-original-device 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 PROBE_WIDTH=1280 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --hue-original-device --current-mini-stock
  ;;
 b)
  ci_check record_case supplemental-hue-1280-scene-hue-aftercheck 120 env PILOTSUITE_QA_FAILURE_RECEIPT=1 PILOTSUITE_QA_WEB_GENERATION=da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613 PROBE_WIDTH=1280 node scripts/test_app_direct_stock_cockpit_browser.cjs --main-app --scene-hue-aftercheck --current-mini-stock
  ;;
 *) exit 2;;
esac
