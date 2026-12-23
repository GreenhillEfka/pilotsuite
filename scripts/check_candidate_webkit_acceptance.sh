#!/usr/bin/env bash
# Production JavaScript, synthetic Home Assistant/Recorder fixtures only.
# Neither an integrated test nor a CI success attests the live household.
set -euo pipefail
export PILOTSUITE_BROWSER_ENGINE=webkit
# Record only public case labels/timing/status. Never print environment values,
# fixture payloads, or command arguments as part of this summary.
suite_started=$SECONDS
completed=0
failed=0
summary() {
  local status=$?
  printf '\n[acceptance-summary] completed=%d failed=%d elapsed_seconds=%d exit=%d\n'     "$completed" "$failed" "$((SECONDS-suite_started))" "$status"
  return "$status"
}
trap summary EXIT
run() {
  local label=$1 started=$SECONDS status=0
  printf '\n[acceptance] %s\n' "$label"
  shift
  if timeout --signal=TERM --kill-after=5s 90s "$@"; then
    status=0
  else
    status=$?
  fi
  ((++completed))
  printf '[acceptance-duration] case=%s elapsed_seconds=%d exit=%d\n'     "$label" "$((SECONDS-started))" "$status"
  if (( status != 0 )); then ((++failed)); fi
  return 0
}
run native-session-handoff node scripts/test_native_session_handoff_browser.cjs
run registry-search node scripts/test_brain_registry_search_browser.cjs
run scene-search node scripts/test_brain_scene_search_browser.cjs
run helper-search node scripts/test_brain_helper_search_browser.cjs
run contextual-device-glyphs node scripts/test_context_entity_glyphs_browser.cjs
run native-pinned-history node scripts/test_native_brain_history_expand_browser.cjs
run native-semantic-history env PILOTSUITE_TEST_SEMANTIC_HISTORY=1 node scripts/test_native_brain_history_expand_browser.cjs
run native-semantic-camera node scripts/test_semantic_camera_zoom_browser.cjs
run native-zone-camera-still node scripts/test_zone_camera_still_browser.cjs
run native-binary-timeline node scripts/test_binary_sensor_timeline_browser.cjs
run native-generic-history node scripts/test_native_generic_history_browser.cjs
run native-subroom-history env PILOTSUITE_TEST_SUBROOM_HISTORY=1 node scripts/test_native_generic_history_browser.cjs
run native-subroom-binary env PILOTSUITE_TEST_SUBROOM_HISTORY=1 node scripts/test_binary_sensor_timeline_browser.cjs
run auto-mini-runs node scripts/test_zone_auto_mini_runs_browser.cjs
run full-startup-path-authority node scripts/test_full_startup_path_authority_browser.cjs
run overview-current-path-authority node scripts/test_brain_overview_current_paths_browser.cjs
run mini-lifecycle node scripts/test_native_mini_brain_lifecycle_browser.cjs
run mini-native-controls node scripts/test_native_mini_device_controls_browser.cjs
run native-fan-card node scripts/test_native_fan_card_browser.cjs
run observed-only-cover node scripts/test_read_only_cover_browser.cjs
run premium-theme node scripts/test_premium_theme_browser.cjs
run standalone-theme node scripts/test_standalone_theme_browser.cjs
run standalone-utility-navigation node scripts/test_standalone_utility_navigation_browser.cjs
run native-ai-catalogue node scripts/test_native_ai_task_catalog_browser.cjs
run edited-scene-staged node scripts/test_edited_scene_save_browser.cjs
run dry-scene-draft node scripts/test_native_scene_draft_browser.cjs
run scene-live-staged node scripts/test_scene_live_test_browser.cjs
run witnessed-zone-undo node scripts/test_witnessed_undo_timeline_browser.cjs
run full-brain-rule-comparison node scripts/test_native_brain_inline_rule_comparison_browser.cjs
run exact-lux-condition-link node scripts/test_native_brain_lux_condition_browser.cjs
run exact-percent-trigger-link node scripts/test_native_brain_percent_source_browser.cjs
run exact-manual-helper node scripts/test_manual_helper_direct_browser.cjs
run native-afterrun-editor-return node scripts/test_native_afterrun_junction_browser.cjs
run native-legacy-rule-wayfinding node scripts/test_native_afterrun_junction_browser.cjs --legacy-rule-wayfinding
run brain-shared-anatomy node scripts/test_shared_anatomy_browser.cjs
run brain-anatomy-binding node scripts/test_native_brain_anatomical_binding_browser.cjs
run brain-anatomy-default node scripts/test_brain_anatomical_default_browser.cjs
run habitus-recorder-status node scripts/test_native_habitus_settings_recorder_browser.cjs
run native-existing-observation-status node scripts/test_zone_existing_observation_status_browser.cjs
run deep-media-parity node scripts/test_deep_media_parity_browser.cjs
run media-capability-cards node scripts/test_native_zone_media_cards_browser.cjs
run stock-zone-names node scripts/test_stock_zone_display_names_browser.cjs
run local-styx-brain node scripts/test_brain_styx_assistant_browser.cjs
run local-styx-measurements node scripts/test_styx_local_measurements_browser.cjs
run motion-route-history node scripts/test_brain_motion_routes_browser.cjs
run finite-motion-learning node scripts/test_finite_motion_learning_browser.cjs
run brain-derived-render-gate node scripts/test_brain_semantic_render_gate_browser.cjs
run hermes-preset-gated node scripts/test_hermes_preset_browser.cjs
run native-styx-text-gated node scripts/test_native_styx_text_panel_browser.cjs
run native-wiki-changelog node scripts/test_native_wiki_changelog_browser.cjs
run native-original-store-update-card node scripts/test_native_store_original_card_browser.cjs
run global-zone-status-enrollment node scripts/test_global_zone_status_enrollment_browser.cjs
# Exercise the actual App shell, not just its packaged modules. The flags
# select one fixture at a time; don't inherit unrelated scene/timeline flags.
for mode in modern legacy; do
  for width in 320 1280; do
    run "mini-app-$mode-$width" env PILOTSUITE_TEST_MINI_CONTROL="$mode" PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
    run "media-app-$mode-$width" env PILOTSUITE_TEST_ZONE_MEDIA="$mode" PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
    run "registry-app-$mode-$width" env PILOTSUITE_TEST_BRAIN_REGISTRY_SEARCH="$mode" PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
    run "styx-app-$mode-$width" env PILOTSUITE_TEST_BRAIN_STYX="$mode" PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  done
done

for width in 320 1280; do
  for sensor_view in mini full; do
    run "binary-timeline-$sensor_view-app-$width" env PILOTSUITE_TEST_BINARY_TIMELINE="$sensor_view" PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
    run "semantic-sensor-$sensor_view-app-$width" env PILOTSUITE_TEST_BRAIN_SEMANTIC_SENSOR="$sensor_view" PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  done
  run "manual-helper-app-$width" env PILOTSUITE_TEST_MANUAL_HELPER=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "percent-trigger-app-$width" env PILOTSUITE_TEST_BRAIN_PERCENT_SOURCE=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "lux-condition-app-$width" env PILOTSUITE_TEST_BRAIN_LUX_CONDITION=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "observed-cover-app-$width" env PILOTSUITE_TEST_COVER_READ=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "scene-search-app-$width" env PILOTSUITE_TEST_BRAIN_SCENE_SEARCH=1 PILOTSUITE_TEST_BRAIN_REGISTRY_SEARCH=modern PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "subroom-history-app-$width" env PILOTSUITE_TEST_INLINE_ZONE_HISTORY=subroom PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "context-glyphs-app-$width" env PILOTSUITE_TEST_INLINE_ZONE_HISTORY=generic PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "local-ai-status-app-$width" env PILOTSUITE_TEST_AI_LOCAL_STATUS=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "existing-observation-status-app-$width" env PILOTSUITE_TEST_EXISTING_OBSERVATION_STATUS=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "original-store-update-app-$width" env PILOTSUITE_TEST_APP_UPDATE_ORIGINAL=1 PILOTSUITE_TEST_VERSION_ATTESTATION=modern PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "scene-live-app-$width" env PILOTSUITE_TEST_ZONE_SCENES=modern-live PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "full-light-details-app-$width" env PILOTSUITE_TEST_MODERN_BRAIN_ORIGINAL=1 PILOTSUITE_TEST_MODERN_BRAIN_DETAILS_ONLY=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "shared-anatomy-app-$width" env PILOTSUITE_TEST_BRAIN_SHARED_ANATOMY=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "startup-path-app-$width" env PILOTSUITE_TEST_BRAIN_STARTUP_PATHS=active PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "common-media-app-$width" env PILOTSUITE_TEST_MEDIA_COMMON=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "full-media-details-app-$width" env PILOTSUITE_TEST_MODERN_BRAIN_MEDIA_ORIGINAL=1 PILOTSUITE_TEST_BRAIN_MEDIA_DIALOG=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  for camera_view in mini full; do
    run "semantic-camera-$camera_view-app-$width" env PILOTSUITE_TEST_CAMERA_SEMANTIC="$camera_view" PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  done
  run "full-camera-app-$width" env PILOTSUITE_TEST_MODERN_BRAIN_CAMERA_ORIGINAL=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "zone-camera-still-app-$width" env PILOTSUITE_TEST_ZONE_CAMERA_STILL=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "mini-camera-app-$width" env PILOTSUITE_TEST_MODERN_BRAIN_CAMERA_ORIGINAL=1 PILOTSUITE_TEST_CAMERA_MINI=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "unified-navigation-app-$width" env PILOTSUITE_EDITOR_TEST_MODE=native PILOTSUITE_TEST_EDITOR_NAVIGATION=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  for device_view in zone mini full; do
    run "climate-details-app-$device_view-$width" env PILOTSUITE_TEST_MODERN_BRAIN_CLIMATE_ORIGINAL=1 PILOTSUITE_TEST_CLIMATE_DIALOG="$device_view" PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
    run "vacuum-details-app-$device_view-$width" env PILOTSUITE_TEST_MODERN_BRAIN_VACUUM_ORIGINAL=1 PILOTSUITE_TEST_VACUUM_DIALOG="$device_view" PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
    run "fan-details-app-$device_view-$width" env PILOTSUITE_TEST_FAN_DIALOG="$device_view" PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  done
done

# All independent fixtures have now run. A single failure still fails CI.
(( completed > 0 && failed == 0 ))
