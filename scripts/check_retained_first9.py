#!/usr/bin/env python3
"""Read-only preflight for the bounded synthetic retained component subset.

This is deliberately not the ordinary WebKit gate, a direct stock owner test,
or a native package/install. No fixture, browser process, service or network is
started by this preflight; the existing browser metadata inspector is reused.
"""
import argparse
import hashlib
import json
import os
import re
import shlex
import subprocess
from collections import Counter
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
BASE = "6bfe49ae4bcd57a23edfc5669c99e4696b36e774"
MANIFEST_SHA = "97c8ad1b1215a742ca80a6442281316bcf758608f45a7f480ca97e67eb79f042"
SELECTOR_LEAVES = {
    "M\tscripts/check_candidate_webkit_acceptance.sh",
    "A\tscripts/check_retained_first9.py",
    "A\tscripts/retained_first9.json",
    "A\tscripts/test_retained_first9_selection.sh",
}
# An exact separately versioned diagnostic adapter may follow the selector;
# only these six existing diagnostic workflow/runner leaves are admitted.
# No App/core/fixture product mutation or generic caller/grant is tolerated.
ADAPTER_LEAVES = {
    "M\t.github/workflows/ci.yml",
    "A\tscripts/current_direct_preview/cases.sh",
    "A\tscripts/current_direct_preview/plan.json",
    "A\tscripts/current_direct_preview/receipts.py",
    "A\tscripts/current_direct_preview/run-opt-in.sh",
    "A\tscripts/current_direct_preview/test_static.py",
}


def require(ok, reason):
    if not ok:
        raise SystemExit("HOLD: retained first9 " + reason)


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def list_labels(*args):
    return subprocess.check_output(
        ["bash", "scripts/check_candidate_webkit_acceptance.sh", "--list", *args],
        cwd=ROOT,
    )


def verify_source(phase):
    require(Path.cwd().resolve() == ROOT, "requires exact source repository root")
    raw = (ROOT / "scripts/retained_first9.json").read_bytes()
    require(digest(raw) == MANIFEST_SHA, "manifest identity mismatch")
    plan = json.loads(raw)
    require(plan["baseTree"] == BASE and plan["legacyIdentityCount"] == 215
            and plan["retiredPremiseCount"] == 125 and plan["retainedComponentCount"] == 90,
            "legacy identity contract mismatch")
    candidate = git("rev-parse", "HEAD").decode().strip()
    require(re.fullmatch(r"[0-9a-f]{40}", candidate) is not None, "no exact candidate")
    def leaves(parent, child):
        return set(git("diff", "--name-status", "--no-renames", parent, child).decode().splitlines())
    parent_tree = git("rev-parse", "HEAD^1^{tree}").decode().strip()
    if parent_tree == BASE:
        require(leaves("HEAD^1", "HEAD") == SELECTOR_LEAVES, "unexpected selector leaf change")
    else:
        require(git("rev-parse", "HEAD^1^1^{tree}").decode().strip() == BASE, "frozen selector parent mismatch")
        require(leaves("HEAD^1^1", "HEAD^1") == SELECTOR_LEAVES, "unexpected selector leaf change")
        require(leaves("HEAD^1", "HEAD") == ADAPTER_LEAVES, "unexpected diagnostic adapter leaf change")
    require(subprocess.run(["git", "diff", "--quiet", "HEAD", "--"], cwd=ROOT).returncode == 0,
            "tracked source is not exact checkout")
    for path, key in [("pilotsuite", "appTree"),
                      ("pilotsuite/pilotsuite/web/app-panel", "appPanelTree"),
                      ("custom_components/pilotsuite_single_action", "historicalComparatorTree")]:
        require(git("rev-parse", "HEAD:" + path).decode().strip() == plan[key], "loader tree mismatch")
    identity = json.loads((ROOT / "pilotsuite/pilotsuite/app_asset_identity.json").read_bytes())
    require(identity["app_panel_generation"] == {"generation": plan["appGeneration"], "version": plan["candidateVersion"]},
            "current App generation mismatch")
    runner = "scripts/check_candidate_webkit_acceptance.sh"
    before = git("show", BASE + ":" + runner)
    current = (ROOT / runner).read_bytes()
    require(digest(before) == plan["ordinaryRunnerSourceSHA256"]
            and digest(current) == plan["selectorRunnerSourceSHA256"], "runner source mismatch")
    require(re.findall(rb"^run .+$", before, re.M) == re.findall(rb"^run .+$", current, re.M),
            "original fixture invocations changed")
    normal = list_labels()
    require(digest(normal) == plan["ordinaryRunnerRosterSHA256"] and len(normal.splitlines()) == 177,
            "ordinary inventory changed")
    labels = []
    partitions = Counter()
    for name in ("tdz", "premises"):
        cases = plan["phases"][name]["cases"]
        expected = [r["label"] for r in cases]
        require(len(expected) == (4 if name == "tdz" else 5) and len(set(expected)) == len(expected),
                "partial roster malformed")
        expected_raw = ("\n".join(expected) + "\n").encode()
        require(list_labels("--retained-first9", name) == expected_raw, "partial roster changed")
        for index in (1, 2):
            shard = list_labels("--shard", str(index), "2", "--retained-first9", name)
            require(shard == ("\n".join(expected[index-1::2]) + "\n").encode(), "partial shard mapping changed")
        require(plan["phases"][name]["maxSecondsIncludingKillGrace"] == ((len(expected) + 1) // 2) * 95,
                "partial time bound mismatch")
        for r in cases:
            label, argv = r["label"], r["argv"]
            require(r["identity"] == "step15:" + label and r["status"] == "HOLD_CURRENT_EXECUTION_NOT_RUN"
                    and argv[:1] == ["node"] and len(argv) in (2, 3), "individual identity mismatch")
            require(len(argv) == 2 or (label == "label-invalidation-scroll" and argv[2] == "--label-scroll"),
                    "unexpected fixture selector")
            path = argv[1]
            require(re.fullmatch(r"scripts/test_[a-z0-9_]+_browser\.cjs", path) is not None
                    and "legacy_habitus_app_ingress" not in path, "retired or foreign fixture")
            invocations = [shlex.split(line) for line in current.decode().splitlines() if line.startswith("run " + label + " ")]
            require(invocations == [["run", label, *argv]], "selected invocation mismatch")
            require(digest((ROOT / path).read_bytes()) == r["sourceSHA256"] == plan["fixtureSourceSHA256"][path],
                    "selected fixture source mismatch")
            require(r["loaderPartition"]["widths"] == [320, 1280], "width obligation changed")
            partitions[tuple(r["loaderPartition"]["loaders"])] += 1
            labels.append(label)
    require(len(labels) == len(set(labels)) == 9, "partial union malformed")
    require(partitions == {("historical-native-comparator", "current-packaged-app-renderer"): 7,
                           ("historical-native-comparator",): 2}, "loader partition changed")
    require(set(plan["fixtureSourceSHA256"]) == {r["argv"][1] for v in plan["phases"].values() for r in v["cases"]},
            "fixture file inventory mismatch")
    require(len(plan["normalRequiredJobIds"]) == 6 and len(set(plan["normalRequiredJobIds"])) == 6,
            "ordinary gate identity mismatch")
    # Top-level inherited mode, screenshot, browser override or shard receipts
    # may change required coverage or contaminate retained logs. Do not silently normalize.
    forbidden = {"PILOTSUITE_VISUAL_SCREENSHOTS", "PILOTSUITE_WIKI_SCREENSHOTS", "PILOTSUITE_WIKI_BROWSER_PATH",
                 "PILOTSUITE_WEBKIT_SHARD_PROGRESS", "PILOTSUITE_WEBKIT_SHARD_RECEIPT", "PROBE_WIDTH"}
    prefixes = ("PILOTSUITE_TEST_", "PILOTSUITE_EXPECT_", "PILOTSUITE_LEGACY_", "PILOTSUITE_EDITOR_TEST_", "PILOTSUITE_QA_")
    require(not any(k in forbidden or k.startswith(prefixes) for k in os.environ), "inherited fixture selector present")
    require(os.environ.get("PILOTSUITE_BROWSER_ENGINE") == "webkit", "browser engine mismatch")
    return candidate, plan["phases"][phase]["maxSecondsIncludingKillGrace"]


# Same existing metadata-only WebKit check as the direct lab, without probing
# unused Core/Python dependencies or importing/starting Playwright. Resolver
# matches the actual fixture import, all files are closed source paths.
BROWSER_PROBE = r"""
const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
try {
 if(process.platform!=='linux'||process.arch!=='x64'||process.versions.node!=='24.24.0')throw Error('host');
 const resolve=createRequire(path.join(process.cwd(),'scripts/test_context_entity_glyphs_browser.cjs')).resolve;
 const canonical=fs.realpathSync(resolve('playwright'));
 for(const name of ['PILOTSUITE_PLAYWRIGHT','PLAYWRIGHT'])
  if(process.env[name]&&fs.realpathSync(resolve(process.env[name]))!==canonical)throw Error('resolver');
 const {browser}=require('./scripts/check_app_direct_lab.cjs');
 if(browser({...process.env,PILOTSUITE_PLAYWRIGHT:canonical},false,0,fs,(spec,from)=>from?createRequire(from).resolve(spec):resolve(spec)))throw Error('browser');
 console.log('retained first9 WebKit metadata exact');
} catch {console.error('HOLD: retained first9 exact Linux-x64 Node/Playwright/WebKit unavailable');process.exitCode=1;}
"""


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--phase", required=True, choices=("tdz", "premises"))
    phase = parser.parse_args().phase
    candidate, budget = verify_source(phase)
    subprocess.run(["node", "-e", BROWSER_PROBE], cwd=ROOT, check=True, timeout=10)
    print("[retained-first9-source] candidate=" + candidate + " base=" + BASE
          + " manifest=" + MANIFEST_SHA + " phase=" + phase + " maximum_seconds=" + str(budget)
          + " loader=paired-synthetic-comparison HOLD_NO_RUNTIME_RECEIPT")


if __name__ == "__main__":
    main()
