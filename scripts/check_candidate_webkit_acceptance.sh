#!/usr/bin/env bash
# Production JavaScript, synthetic Home Assistant/Recorder fixtures only.
# Neither an integrated test nor a CI success attests the live household.
set -euo pipefail
normal_inherited_engine=${PILOTSUITE_BROWSER_ENGINE-}
export PILOTSUITE_BROWSER_ENGINE=webkit
usage() {
  printf 'Usage: %s [--list [--shard INDEX COUNT] | --shard INDEX COUNT | --parallel COUNT]\n' "$0" >&2
  printf 'Parallel COUNT is 2 or 3; INDEX is one-based. Without options run every case sequentially.\n' >&2
  printf 'Normal retained source-custody preview: --parallel 2 --normal-retained CONTEXT or --list [--shard INDEX COUNT] --normal-retained CONTEXT. Context must be separately verified.\n' >&2
  exit 2
}
parallel() {
  local count=$1 dir index status=0 child_status=0 started=$SECONDS
  shift
  local -a selection=("$@")
  local -a pids=()
  dir=$(mktemp -d "${TMPDIR:-/tmp}/pilotsuite-webkit-shards.XXXXXXXX")
  cancel() {
    if (( ${#pids[@]} )); then kill "${pids[@]}" 2>/dev/null || true; fi
    wait || true
    exit 130
  }
  trap "rm -rf -- ${dir@Q}" EXIT
  trap cancel INT TERM
  bash "$0" --list "${selection[@]}" >"$dir/expected"
  LC_ALL=C sort "$dir/expected" >"$dir/expected.sorted"
  if [[ ! -s "$dir/expected.sorted" ]] || [[ $(LC_ALL=C uniq -d "$dir/expected.sorted") ]]; then
    printf '[acceptance-shards] invalid/duplicated case inventory\n' >&2
    exit 1
  fi
  if (( ${#selection[@]} )); then
    # A closed tranche may not silently lose a case before a worker even starts.
    normal_expected "${selection[1]}" >"$dir/selected.expected"
    diff -u "$dir/selected.expected" "$dir/expected"
  fi
  for ((index=1;index<=count;index++)); do
    mkdir "$dir/fixture-$index"
    # FD 3 streams only the scheduler's public progress records. Raw child
    # logs remain separate and are replayed unchanged at terminal collection.
    if [[ ${selection[0]:-} == --normal-retained ]]; then
      TMPDIR="$dir/fixture-$index" PILOTSUITE_WEBKIT_SHARD_RECEIPT="$dir/cases-$index" \
        PILOTSUITE_WEBKIT_SHARD_PROGRESS=1 PILOTSUITE_NORMAL_PARENT="$dir" \
        bash "$0" --shard "$index" "$count" "${selection[@]}" 3>&1 >"$dir/shard-$index.log" 2>&1 &
    else
      TMPDIR="$dir/fixture-$index" PILOTSUITE_WEBKIT_SHARD_RECEIPT="$dir/cases-$index" \
        PILOTSUITE_WEBKIT_SHARD_PROGRESS=1 \
        bash "$0" --shard "$index" "$count" "${selection[@]}" 3>&1 >"$dir/shard-$index.log" 2>&1 &
    fi
    pids+=("$!")
  done
  for ((index=1;index<=count;index++)); do
    if wait "${pids[index-1]}"; then child_status=0; else child_status=$?; status=1; fi
    printf '\n[acceptance-shard] %d/%d exit=%d\n' "$index" "$count" "$child_status"
    # Retained opt-in never replays raw case or child-shell output.
    if (( ! ${#selection[@]} )); then cat "$dir/shard-$index.log"; fi
  done
  : >"$dir/observed"
  for ((index=1;index<=count;index++)); do
    if [[ -s "$dir/cases-$index" ]]; then cat "$dir/cases-$index" >>"$dir/observed"; else status=1; fi
  done
  cut -f1 "$dir/observed" | LC_ALL=C sort >"$dir/observed.sorted"
  if (( ${#selection[@]} )); then
    if ! cmp -s "$dir/expected.sorted" "$dir/observed.sorted"; then status=1; fi
  elif ! diff -u "$dir/expected.sorted" "$dir/observed.sorted"; then status=1; fi
  if ! awk -F '\t' 'NF!=2 || $2!="0" {failed=1} END{exit failed}' "$dir/observed"; then status=1; fi
  if (( ${#selection[@]} )); then
    if ! normal_retained_receipts "$dir" "$count" "${selection[1]}"; then status=1; fi
  fi
  printf '[acceptance-shards] processes=%d completed=%d expected=%d elapsed_seconds=%d exit=%d\n' \
    "$count" "$(wc -l <"$dir/observed")" "$(wc -l <"$dir/expected")" "$((SECONDS-started))" "$status"
  if (( ${#selection[@]} )); then
    # Source custody also rechecked after all child processes have exited.
    if ! normal_check "${selection[1]}"; then status=1; fi
    # Seal/validate actual external raw receipts BEFORE the shard temp tree
    # is deleted. This is a captured component, not a released product gate.
    if [[ -n ${PILOTSUITE_NORMAL_RETAINED_COLLECTION:-} ]]; then
      if ! normal_collection "${selection[1]}" --finish --scheduler-dir "$dir"; then status=1; fi
    fi
    printf '[normal-retained-subgate] context=%s roster=%d component_exit=%d product_release_authorized=false\n' "${selection[1]}" "$(wc -l <"$dir/expected")" "$status"
    return "$status"
  fi
  return "$status"
}
# Parent proves the exact closed per-shard label/status roster and hashes
# actual raw child bytes before its private temporary tree is deleted. Raw
# case or child-shell output is never replayed in this explicit opt-in mode.
normal_retained_receipts() {
  local dir=$1 count=$2 context=$3 index label code extra raw digest n=0
  local sealed="$dir/normal-retained-verified"
  : >"$sealed"
  for ((index=1;index<=count;index++)); do
    bash "$0" --list --shard "$index" "$count" --normal-retained "$context" >"$dir/retained-labels-$index" || return 1
    [[ -s "$dir/cases-$index" && ! -L "$dir/cases-$index" ]] || return 1
    cut -f1 "$dir/cases-$index" >"$dir/retained-observed-$index" || return 1
    cmp -s "$dir/retained-labels-$index" "$dir/retained-observed-$index" || return 1
    # Exactly two fields and canonical finite shell exit; never reflect a
    # malformed line, file name, exception message or raw fixture value.
    awk -F '\t' 'NF!=2 || $2 !~ /^(0|[1-9][0-9]?[0-9]?)$/ || $2+0>255 {bad=1} END{exit bad}' "$dir/cases-$index" || return 1
    while IFS=$'\t' read -r label code extra; do
      [[ $label =~ ^[a-z0-9][a-z0-9-]*$ && $code =~ ^(0|[1-9][0-9]{0,2})$ && -z $extra ]] || return 1
      raw="$dir/fixture-$index/retained-$label.log"
      # Actual collected mode stores raw bytes in the qualified caller's
      # private collection, not the soon-deleted scheduling directory.
      if [[ -n ${PILOTSUITE_NORMAL_RETAINED_COLLECTION:-} ]]; then
        raw="$PILOTSUITE_NORMAL_RETAINED_COLLECTION/cases/$label/process.log"
      fi
      [[ -f "$raw" && ! -L "$raw" ]] || return 1
      digest=$(sha256sum <"$raw") || return 1
      digest=${digest%% *}
      [[ $digest =~ ^[a-f0-9]{64}$ ]] || return 1
      printf '%s\t%s\t%s\n' "$label" "$code" "$digest" >>"$sealed"
      ((++n))
    done <"$dir/cases-$index"
  done
  [[ $n == $(wc -l <"$dir/expected") ]] || return 1
  while IFS=$'\t' read -r label code digest; do
    printf '[normal-retained-receipt] context=%s case=%s exit=%s sha256=%s\n' "$context" "$label" "$code" "$digest"
  done <"$sealed"
}
# Normal comparator context is a separately materialized source workspace.
# Use the actual current checkout's harness, never an archived harness copy.
normal_source_root() { cd -- "$(dirname -- "$0")" && pwd -P; }
normal_expected() { bash "$0" --list | "${PYTHON:-python3}" -E -B "$(normal_source_root)/normal_app_gate/contract.py" --retained-roster "$1"; }
normal_collection() {
  local context=$1; shift
  [[ -n ${PILOTSUITE_NORMAL_RETAINED_COLLECTION:-} && ${PILOTSUITE_NORMAL_RETAINED_HEADER_SHA:-} =~ ^[a-f0-9]{64}$ ]] || return 1
  "${PYTHON:-python3}" -I -B "$(normal_source_root)/normal_app_gate/retained_context_capture.py" --context "$context" --receipt "$PILOTSUITE_NORMAL_CONTEXT_RECEIPT" --collection "$PILOTSUITE_NORMAL_RETAINED_COLLECTION" --header-sha "$PILOTSUITE_NORMAL_RETAINED_HEADER_SHA" "$@"
}
normal_check() {
  [[ -n ${PILOTSUITE_NORMAL_CONTEXT_RECEIPT:-} ]] || { printf 'HOLD: no normal component source custody\n' >&2; return 1; }
  local name
  [[ -z $normal_inherited_engine || $normal_inherited_engine == webkit ]] || { printf 'HOLD: foreign component browser engine\n' >&2; return 1; }
  # Closed inherited fixture selector boundary. All other PILOTSUITE_/PS_
  # variables are denied, including width, scene source, route-case (can
  # silently select zero cases), screenshots and alternate Python paths.
  # The two browser infrastructure paths remain the existing lab's pinned
  # inputs; this source-only subgate is not a browser qualification.
  for name in $(compgen -v); do
    case $name in
      PILOTSUITE_NORMAL_CONTEXT_RECEIPT|PILOTSUITE_NORMAL_PARENT|PILOTSUITE_NORMAL_RETAINED_COLLECTION|PILOTSUITE_NORMAL_RETAINED_HEADER_SHA|PILOTSUITE_WEBKIT_SHARD_PROGRESS|PILOTSUITE_WEBKIT_SHARD_RECEIPT|PILOTSUITE_BROWSER_ENGINE|PILOTSUITE_PLAYWRIGHT|PILOTSUITE_WEBKIT_PATH) ;;
      PILOTSUITE_*|PS_*|PROBE_WIDTH|PLAYWRIGHT|NODE_OPTIONS|NODE_PATH|PYTHONPATH|PYTHONHOME|PYTHONSTARTUP|PYTHONUSERBASE|PYTHONOPTIMIZE|PYTHONINSPECT|LD_PRELOAD|DYLD_INSERT_LIBRARIES)
        printf 'HOLD: inherited component fixture selector must be absent\n' >&2; return 1;;
    esac
  done
  "${PYTHON:-python3}" -E -B "$(normal_source_root)/normal_app_gate/custody.py" --context "$1" --check-context "$PILOTSUITE_NORMAL_CONTEXT_RECEIPT" || return 1
  # The old source-only scheduler still works without a collection. Actual
  # capture requires the exact parent-owned prepared header and digest.
  if [[ ${PILOTSUITE_NORMAL_RETAINED_COLLECTION+x} || ${PILOTSUITE_NORMAL_RETAINED_HEADER_SHA+x} ]]; then
    normal_collection "$1" --check-prepared || return 1
  fi
}
normal_context=''
declare -A normal_labels=()
list=false
shard_index=1
shard_count=1
if [[ ${1:-} == --parallel ]]; then
  if [[ $# == 4 && $2 == 2 && $3 == --normal-retained && $4 =~ ^(current-app|archived-native|mixed-comparator)$ ]]; then
    [[ ! ${PILOTSUITE_NORMAL_PARENT+x} && ! ${PILOTSUITE_WEBKIT_SHARD_RECEIPT+x} && ! ${PILOTSUITE_WEBKIT_SHARD_PROGRESS+x} ]] || usage
    normal_check "$4"
    if [[ -n ${PILOTSUITE_NORMAL_RETAINED_COLLECTION:-} ]]; then umask 077; fi
    parallel "$2" "$3" "$4"
    exit $?
  fi
  [[ $# == 2 && $2 =~ ^[23]$ ]] || usage
  parallel "$2"
  exit $?
fi
if [[ ${1:-} == --list ]]; then list=true; shift; fi
if [[ ${1:-} == --shard ]]; then
  [[ ( $# == 3 || ( $# == 5 && $4 == --normal-retained ) ) && $2 =~ ^[123]$ && $3 =~ ^[23]$ && $2 -le $3 ]] || usage
  shard_index=$2 shard_count=$3
  shift 3
fi
if [[ ${1:-} == --normal-retained ]]; then
  [[ $# == 2 && $2 =~ ^(current-app|archived-native|mixed-comparator)$ && ( $shard_count == 1 || $shard_count == 2 ) ]] || usage
  normal_context=$2; shift 2
  if ! $list; then
    [[ $shard_count == 2 && ${PILOTSUITE_WEBKIT_SHARD_PROGRESS:-0} == 1 && -n ${PILOTSUITE_NORMAL_PARENT:-} && -d $PILOTSUITE_NORMAL_PARENT && ! -L $PILOTSUITE_NORMAL_PARENT && $TMPDIR == "$PILOTSUITE_NORMAL_PARENT/fixture-$shard_index" && ${PILOTSUITE_WEBKIT_SHARD_RECEIPT:-} == "$PILOTSUITE_NORMAL_PARENT/cases-$shard_index" ]] || usage
    normal_check "$normal_context"
  fi
  roster=$(normal_expected "$normal_context")
  while IFS= read -r label; do
    [[ $label =~ ^[a-z0-9][a-z0-9-]*$ && ! ${normal_labels[$label]+x} ]] || usage
    normal_labels[$label]=1
  done <<< "$roster"
  (( ${#normal_labels[@]} > 0 )) || usage
fi
[[ $# == 0 ]] || usage
case_index=0
receipt=${PILOTSUITE_WEBKIT_SHARD_RECEIPT:-}
if [[ -n $receipt ]] && ! $list; then : >"$receipt"; fi
live_progress=false
if (( shard_count>1 )) && ! $list && [[ ${PILOTSUITE_WEBKIT_SHARD_PROGRESS:-0} == 1 ]]; then
  # Only the parent-provided output descriptor is allowed; do not silently
  # claim progress with a missing channel. The actual tests never inherit it.
  if ! { : >&3; } 2>/dev/null; then
    printf '[acceptance-progress] missing scheduler output channel\n' >&2
    exit 2
  fi
  live_progress=true
fi
unset PILOTSUITE_WEBKIT_SHARD_PROGRESS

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
if ! $list; then trap summary EXIT; fi
active_case_pid=''
cancel_case() {
  if [[ -n $active_case_pid ]]; then
    kill "$active_case_pid" 2>/dev/null || true
    wait "$active_case_pid" 2>/dev/null || true
  fi
  exit 130
}
if (( shard_count>1 )) && ! $list; then trap cancel_case INT TERM; fi
run() {
  local label=$1 started=$SECONDS status=0 elapsed raw
  [[ $label =~ ^[a-z0-9][a-z0-9-]*$ ]] || { printf 'Invalid acceptance case label\n' >&2; exit 2; }
  if [[ -n $normal_context && ! ${normal_labels[$label]+x} ]]; then return 0; fi
  ((++case_index))
  if (( (case_index-1)%shard_count+1 != shard_index )); then return 0; fi
  if $list; then printf '%s\n' "$label"; return 0; fi
  printf '\n[acceptance] %s\n' "$label"
  if $live_progress; then
    printf '[acceptance-progress] shard=%d/%d case=%s event=start\n' "$shard_index" "$shard_count" "$label" >&3
  fi
  shift
  if (( shard_count>1 )); then
    if [[ -n $normal_context ]]; then
      raw="$TMPDIR/retained-$label.log"
      [[ ! -e "$raw" && ! -L "$raw" ]] || return 2
      if [[ -n ${PILOTSUITE_NORMAL_RETAINED_COLLECTION:-} ]]; then
        # Same exact declared argv and label, but the closed actual capture
        # adapter records process status/signal/timeout/raw/cleanup before
        # deletion. Only the normalized private record exits this process.
        (exec "${PYTHON:-python3}" -I -B "$(normal_source_root)/normal_app_gate/retained_context_capture.py" --context "$normal_context" --receipt "$PILOTSUITE_NORMAL_CONTEXT_RECEIPT" --collection "$PILOTSUITE_NORMAL_RETAINED_COLLECTION" --header-sha "$PILOTSUITE_NORMAL_RETAINED_HEADER_SHA" --case "$label" -- "$@") 3>&- &
      else
        # Original source-only retained scheduler; no actual gate credit.
        timeout --signal=TERM --kill-after=5s 90s env -u PILOTSUITE_NORMAL_CONTEXT_RECEIPT -u PILOTSUITE_NORMAL_PARENT PYTHONDONTWRITEBYTECODE=1 "$@" >"$raw" 2>&1 3>&- &
      fi
    elif $live_progress; then timeout --signal=TERM --kill-after=5s 90s "$@" 3>&- &
    else timeout --signal=TERM --kill-after=5s 90s "$@" & fi
    active_case_pid=$!
    wait "$active_case_pid" || status=$?
    active_case_pid=''
  elif timeout --signal=TERM --kill-after=5s 90s "$@"; then
    status=0
  else
    status=$?
  fi
  ((++completed))
  if [[ -n $receipt ]]; then printf '%s\t%d\n' "$label" "$status" >>"$receipt"; fi
  elapsed=$((SECONDS-started))
  printf '[acceptance-duration] case=%s elapsed_seconds=%d exit=%d\n' "$label" "$elapsed" "$status"
  if $live_progress; then
    if [[ -n $normal_context ]]; then printf '[acceptance-duration] case=%s elapsed_seconds=%d exit=%d\n' "$label" "$elapsed" "$status" >&3; fi
    printf '[acceptance-progress] shard=%d/%d case=%s event=finish elapsed_seconds=%d exit=%d\n' \
      "$shard_index" "$shard_count" "$label" "$elapsed" "$status" >&3
  fi
  if (( status != 0 )); then
    ((++failed))
    if $live_progress; then
      printf '::error::WebKit case %s failed (shard %d/%d, exit %d)\n' "$label" "$shard_index" "$shard_count" "$status" >&3
    else
      printf '::error::WebKit case %s failed (exit %d)\n' "$label" "$status"
    fi
  fi
  return 0
}
run native-session-handoff node scripts/test_native_session_handoff_browser.cjs
run registry-search node scripts/test_brain_registry_search_browser.cjs
run scene-search node scripts/test_brain_scene_search_browser.cjs
run helper-search node scripts/test_brain_helper_search_browser.cjs
run contextual-device-glyphs node scripts/test_context_entity_glyphs_browser.cjs
run native-pinned-history node scripts/test_native_brain_history_expand_browser.cjs
run native-history-close-listener node scripts/test_native_brain_history_expand_browser.cjs --close-listener-profile
run app-history-close-listener env PILOTSUITE_TEST_PACKAGED_HISTORY=1 node scripts/test_native_brain_history_expand_browser.cjs --close-listener-profile
run native-semantic-history env PILOTSUITE_TEST_SEMANTIC_HISTORY=1 node scripts/test_native_brain_history_expand_browser.cjs
run native-semantic-camera node scripts/test_semantic_camera_zoom_browser.cjs
run native-zone-camera-still node scripts/test_zone_camera_still_browser.cjs
run shared-camera-registry-watch node scripts/test_camera_watch_shared_browser.cjs
run native-binary-timeline node scripts/test_binary_sensor_timeline_browser.cjs
run native-generic-history node scripts/test_native_generic_history_browser.cjs
run shared-summary-timecursor node scripts/test_native_summary_time_cursor_browser.cjs
run shared-zone-gallery-timecursor node scripts/test_native_zone_gallery_time_cursor_browser.cjs
run native-rule-stop-review node scripts/test_native_rule_stop_review_browser.cjs
run zone-presence-attribute-refresh node scripts/test_house_presence_summary_browser.cjs --presence-attr-profile
run house-weather-settings node scripts/test_house_weather_settings_browser.cjs
run house-weather-reference-edit node scripts/test_house_weather_reference_edit_browser.cjs
run brain-outgoing-target-groups node scripts/test_brain_outgoing_groups_browser.cjs
run native-scene-overlap node scripts/test_native_scene_overlap_browser.cjs
run compact-sensor-endpoint node scripts/test_compact_sensor_endpoint_browser.cjs
run sensor-gallery-geometry node scripts/test_sensor_gallery_geometry_browser.cjs
run zone-end-adoption-review node scripts/test_zone_end_review_browser.cjs
run complete-zone-brain-map node scripts/test_complete_zone_brain_map_browser.cjs
run unknown-numeric-inline-history node scripts/test_unknown_numeric_inline_history_browser.cjs
run label-invalidation-scroll node scripts/test_unknown_numeric_inline_history_browser.cjs --label-scroll
run shared-history-lease node scripts/test_shared_history_lease_browser.cjs
run native-subroom-history env PILOTSUITE_TEST_SUBROOM_HISTORY=1 node scripts/test_native_generic_history_browser.cjs
run native-subroom-binary env PILOTSUITE_TEST_SUBROOM_HISTORY=1 node scripts/test_binary_sensor_timeline_browser.cjs
run auto-mini-runs node scripts/test_zone_auto_mini_runs_browser.cjs
run brain-proof-index node scripts/test_brain_proof_index_browser.cjs
run selected-run-evidence node scripts/test_selected_run_evidence_browser.cjs
run selected-run-evidence-parent-close node scripts/test_selected_run_evidence_browser.cjs --parent-close
run native-historical-selection-authority node scripts/test_native_historical_selection_authority_browser.cjs
run rule-zone-run-overview node scripts/test_rule_run_overview_browser.cjs
run full-startup-path-authority node scripts/test_full_startup_path_authority_browser.cjs
run overview-current-path-authority node scripts/test_brain_overview_current_paths_browser.cjs
run mini-lifecycle node scripts/test_native_mini_brain_lifecycle_browser.cjs
run mini-native-controls node scripts/test_native_mini_device_controls_browser.cjs
run native-shared-service node scripts/test_native_shared_service_browser.cjs
run native-fan-card node scripts/test_native_fan_card_browser.cjs
run observed-only-cover node scripts/test_read_only_cover_browser.cjs
run premium-theme node scripts/test_premium_theme_browser.cjs
run standalone-theme node scripts/test_standalone_theme_browser.cjs
run standalone-utility-navigation node scripts/test_standalone_utility_navigation_browser.cjs
run native-ai-catalogue node scripts/test_native_ai_task_catalog_browser.cjs
run edited-scene-staged node scripts/test_edited_scene_save_browser.cjs
run scene-recovery-status node scripts/test_scene_recovery_status_browser.cjs
run dry-scene-draft node scripts/test_native_scene_draft_browser.cjs
run mixed-dry-scene node scripts/test_mixed_scene_dry_browser.cjs
run scene-live-staged node scripts/test_scene_live_test_browser.cjs
run witnessed-zone-undo node scripts/test_witnessed_undo_timeline_browser.cjs
run direct-witnessed-zone-undo node scripts/test_witnessed_undo_timeline_browser.cjs --direct-only
run full-brain-rule-comparison node scripts/test_native_brain_inline_rule_comparison_browser.cjs
run exact-lux-condition-link node scripts/test_native_brain_lux_condition_browser.cjs
run exact-helper-selector-refresh node scripts/test_native_brain_lux_condition_browser.cjs --scan-profile
run exact-percent-trigger-link node scripts/test_native_brain_percent_source_browser.cjs
run exact-manual-helper node scripts/test_manual_helper_direct_browser.cjs
run native-afterrun-editor-return node scripts/test_native_afterrun_junction_browser.cjs
run native-legacy-rule-wayfinding node scripts/test_native_afterrun_junction_browser.cjs --legacy-rule-wayfinding
run brain-shared-anatomy node scripts/test_shared_anatomy_browser.cjs
run brain-anatomy-binding node scripts/test_native_brain_anatomical_binding_browser.cjs
run brain-dense-zone-index node scripts/test_brain_dense_design_browser.cjs
run brain-anatomy-default node scripts/test_brain_anatomical_default_browser.cjs
run habitus-recorder-status node scripts/test_native_habitus_settings_recorder_browser.cjs
run native-existing-observation-status node scripts/test_zone_existing_observation_status_browser.cjs
run deep-media-parity node scripts/test_deep_media_parity_browser.cjs
run media-capability-cards node scripts/test_native_zone_media_cards_browser.cjs
run media-artwork-lifecycle node scripts/test_media_artwork_lifecycle_browser.cjs
run native-sonos-group-scope node scripts/test_native_sonos_media_group_browser.cjs
run stock-zone-names node scripts/test_stock_zone_display_names_browser.cjs
run local-styx-brain node scripts/test_brain_styx_assistant_browser.cjs
run local-styx-measurements node scripts/test_styx_local_measurements_browser.cjs
run motion-route-history node scripts/test_brain_motion_routes_browser.cjs
run selected-brain-motion-context node scripts/test_native_habitus_draft_junction_browser.cjs --contextual-only
run finite-motion-learning node scripts/test_finite_motion_learning_browser.cjs
run brain-derived-render-gate node scripts/test_brain_semantic_render_gate_browser.cjs
run hermes-preset-gated node scripts/test_hermes_preset_browser.cjs
run native-styx-text-gated node scripts/test_native_styx_text_panel_browser.cjs
run native-wiki-changelog node scripts/test_native_wiki_changelog_browser.cjs
run app-wiki-changelog env PILOTSUITE_BROWSER_ENGINE=webkit node scripts/test_project_wiki_browser.cjs
run stable-zone-presentation-layout node scripts/test_stable_presentation_layout_browser.cjs
run sparse-summary-chart-app-1920 env PILOTSUITE_TEST_INLINE_ZONE_HISTORY=sparse PILOTSUITE_LEGACY_HABITUS_VIEWPORT=1920 node scripts/test_legacy_habitus_app_ingress.cjs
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
  run "rule-scene-sections-app-$width" env PILOTSUITE_TEST_ZONE_SCENES=modern-live PILOTSUITE_TEST_RULE_SCENE_SECTIONS=1 PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
  run "scene-passive-legacy-app-$width" env PILOTSUITE_TEST_ZONE_SCENES=legacy-passive PILOTSUITE_LEGACY_HABITUS_VIEWPORT="$width" node scripts/test_legacy_habitus_app_ingress.cjs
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
$list || (( completed > 0 && failed == 0 ))
