"""Native publication retired. Pure historical pair and draft receipt replay.

The active validator cannot issue a native publication intent. Historical
helpers are retained for offline compatibility evidence, not new delivery.
"""
from dataclasses import dataclass
import json
from hashlib import sha256
from pathlib import Path
import re
import subprocess

from release_preflight import ALPHA, git, paired_preflight

REPOSITORY = "GreenhillEfka/pilotsuite"
INTENT_PATH = "docs/RELEASE_INTENT.json"  # Deliberately absent in development.
JOBS = frozenset(("test", "container", "browser", "mobile-webkit", "source", "protocol"))
ASSETS = frozenset(("pilotsuite-native.zip", "pilotsuite-native-receipt.json"))
SHA = re.compile(r"[0-9a-f]{40}")
SEMVER = re.compile(r"(?:0|[1-9][0-9]*)[.](?:0|[1-9][0-9]*)[.](?:0|[1-9][0-9]*)")
FIELDS = frozenset(("schema", "mode", "app_version", "native_version", "control_protocol",
                    "previous_app_source", "previous_native_source"))


def need(ok, message):
    if not ok:
        raise ValueError(message)


def exact_sha(value):
    return isinstance(value, str) and bool(SHA.fullmatch(value)) and value != "0" * 40


def strict_json(raw):
    def pairs(items):
        output = {}
        for key, value in items:
            need(key not in output, "duplicate release intent field")
            output[key] = value
        return output
    return json.loads(raw, object_pairs_hook=pairs)


@dataclass(frozen=True)
class Intent:
    commit: str
    before: str
    app_version: str
    native_version: str
    native_changed: bool


def intent_at(root: Path, commit: str):
    """A missing tracked path is ordinary development, not a release error."""
    # Resolve the reference first; absent revision is not an absent marker.
    need(git(root, "rev-parse", "--verify", f"{commit}^{{commit}}") == commit,
         "release intent reference mismatch")
    listing = git(root, "ls-tree", commit, "--", INTENT_PATH)
    if not listing:
        return None
    need(listing.startswith("100644 blob "), "release intent must be a tracked regular file")
    raw = git(root, "show", f"{commit}:{INTENT_PATH}")
    need(len(raw.encode()) <= 2048, "release intent exceeds bounded schema")
    return raw


def _new_main_intent(root: Path, event: dict, *, event_name: str, candidate: str,
                     current_main: str):
    """Read only the exact trusted-main marker transition; shared with archival replay."""
    need(event_name == "push" and isinstance(event, dict) and
         isinstance(event.get("repository"), dict) and event["repository"].get("full_name") == REPOSITORY and
         event.get("ref") == "refs/heads/main" and
         all(event.get(key) is False for key in ("forced", "created", "deleted")),
         "only a trusted non-forced canonical main push may release")
    before = event.get("before")
    need(exact_sha(candidate) and exact_sha(before) and event.get("after") == candidate
         and current_main == candidate and before != candidate, "stale or invalid main-push identity")
    git(root, "merge-base", "--is-ancestor", before, candidate)
    need(git(root, "rev-parse", "HEAD") == candidate, "release checkout differs from candidate")
    raw = intent_at(root, candidate)
    previous_raw = intent_at(root, before)
    return (None if raw is None or raw == previous_raw else raw), before


def validate_historical_pair_intent(root: Path, event: dict, *, event_name: str,
                                    candidate: str, current_main: str, needs: dict):
    """Pure historical pair receipt replay; never the active delivery entry."""
    raw, before = _new_main_intent(root, event, event_name=event_name, candidate=candidate,
                                   current_main=current_main)
    if raw is None:
        return None
    marker = strict_json(raw)
    need(isinstance(marker, dict) and set(marker) == FIELDS and marker["schema"] == "pilotsuite-release-intent/1"
         and marker["mode"] in ("daily", "manual"), "unsupported release intent schema")
    need(isinstance(marker["app_version"], str) and ALPHA.fullmatch(marker["app_version"])
         and isinstance(marker["native_version"], str) and SEMVER.fullmatch(marker["native_version"])
         and type(marker["control_protocol"]) is int and marker["control_protocol"] > 0
         and exact_sha(marker["previous_app_source"]) and exact_sha(marker["previous_native_source"]),
         "invalid release intent values")
    # The marker must arrive with a new App version on main, not be edited
    # into an already-versioned commit later or replayed after a subsequent push.
    old_app = ALPHA.fullmatch(git(root, "show", f"{before}:VERSION"))
    need(old_app is not None and int(ALPHA.fullmatch(marker["app_version"])[1]) > int(old_app[1]),
         "release intent must accompany a new App version")
    need(isinstance(needs, dict) and set(needs) == JOBS and all(
        isinstance(value, dict) and value.get("result") == "success" for value in needs.values()),
        "all six exact same-run CI jobs must succeed")
    # An arbitrary older ancestor is not the previous product. Require the
    # marker's verified prior source to match the actual main-before content,
    # allowing intervening root-only documentation commits but never stale
    # App or native product trees to justify reusing an already used version.
    for key, path in (("previous_app_source", "pilotsuite"),
                      ("previous_native_source", "custom_components/pilotsuite_single_action")):
        git(root, "merge-base", "--is-ancestor", marker[key], before)
        need(git(root, "rev-parse", f"{marker[key]}:{path}") == git(root, "rev-parse", f"{before}:{path}"),
             "release intent previous product source differs from main before push")
    need(git(root, "show", f"{marker['previous_app_source']}:VERSION") == old_app.group(0),
         "release intent prior App version differs from main before push")
    result = paired_preflight(root, candidate, marker["previous_app_source"], marker["previous_native_source"],
                              marker["native_version"], marker["control_protocol"])
    need(result["candidate"]["version"] == marker["app_version"], "release intent App version mismatch")
    changed = result["previous_native_source"]["tree"] != result["companion"]["tree"]
    return Intent(candidate, before, marker["app_version"], marker["native_version"], changed)


def validate_intent(root: Path, event: dict, *, event_name: str, candidate: str,
                    current_main: str, needs: dict):
    """Retired active native delivery: no new intent can authorize publication.

    Ordinary development/identical intent still has no native publication.
    A deliberate changed marker is not a request for this retired publisher,
    including an App-only intent. App evidence has its own separate validator.
    """
    raw, _ = _new_main_intent(root, event, event_name=event_name, candidate=candidate,
                              current_main=current_main)
    if raw is not None:
        raise ValueError("Native publication retired; use App-only release evidence")
    return None


def verified_asset_pair(intent: Intent, asset: Path, receipt: Path):
    """Use the existing exact committed-byte verifier, not supplied receipt claims."""
    need(type(intent) is Intent, "historical pair receipt required")
    from build_native_marketplace_zip import verify_candidate, receipt_bytes
    result = verify_candidate(asset, receipt, intent.commit)
    need(result["app_version"] == intent.app_version and result["integration_version"] == intent.native_version,
         "candidate artifact versions disagree with release intent")
    asset_data, receipt_data = asset.read_bytes(), receipt.read_bytes()
    need(len(asset_data) == result["bytes"] and sha256(asset_data).hexdigest() == result["sha256"]
         and receipt_data == receipt_bytes(result), "candidate pair changed after verification")
    return {asset.name: asset_data, receipt.name: receipt_data}


def publish_verified_draft(intent: Intent, assets: dict, *, adapter, verify):
    """Pure orchestration contract; no real adapter or invocation is provided.

    `verify` must reproduce the exact ZIP/receipt from local candidate Git.
    `adapter` must use fixed canonical repository, fresh reads and immutable
    IDs, never overwrite or delete. Check scope before every mutation; the
    separately reviewed real adapter must serialize publication and enforce
    immutable tags and safe draft semantics.
    """
    need(type(intent) is Intent and intent.native_changed, "no new native product to publish")
    need(set(assets) == ASSETS and all(isinstance(value, bytes) and value for value in assets.values()),
         "invalid exact native asset pair")
    assets = dict(assets)
    verify(intent, dict(assets))
    tag = intent.native_version

    def current():
        need(adapter.main() == intent.commit, "main advanced; publication stopped")

    def exact_tag():
        need(adapter.tag(tag) == intent.commit, "native tag missing or differs from candidate")

    def release_and_assets(*, complete):
        release = adapter.release(tag)
        need(release is not None and release["tag"] == tag and type(release["draft"]) is bool,
             "release missing or tag mismatch")
        existing = adapter.assets(release["id"])
        need(set(existing) <= ASSETS and (not complete or set(existing) == ASSETS), "release asset set mismatch")
        for name, asset_id in existing.items():
            need(adapter.download(asset_id) == assets[name], "existing remote asset differs; never overwrite")
        return release, existing

    current()
    existing_tag = adapter.tag(tag)
    if existing_tag is None:
        need(adapter.release(tag) is None, "release exists without expected tag")
        current(); adapter.create_tag(tag, intent.commit)  # create-only, never force
    exact_tag()
    release = adapter.release(tag)
    if release is None:
        current(); exact_tag(); adapter.create_draft(tag, intent.commit)
    release, existing = release_and_assets(complete=False)
    if not release["draft"]:
        need(set(existing) == ASSETS, "incomplete published release cannot be altered")
        current(); exact_tag()
        return "already_published"
    release_id = release["id"]
    for name in sorted(ASSETS - set(existing)):
        current(); exact_tag()
        fresh, present = release_and_assets(complete=False)
        need(fresh["id"] == release_id and fresh["draft"] and name not in present,
             "draft changed concurrently; publication stopped")
        adapter.upload_missing(release_id, name, assets[name])
    current(); exact_tag()
    final, final_ids = release_and_assets(complete=True)
    need(final["id"] == release_id and final["draft"], "draft changed before publish")
    current(); exact_tag()
    adapter.publish_draft(release_id, {name:(asset_id,assets[name]) for name,asset_id in final_ids.items()})
    published, published_ids = release_and_assets(complete=True)
    exact_tag()
    need(published["id"] == release_id and not published["draft"] and published_ids == final_ids,
         "publication outcome or immutable asset identities unconfirmed")
    return "published_verified"
