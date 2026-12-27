#!/usr/bin/env python3
"""Read-only source identity check. Does not certify CI, backups or deployment."""

from __future__ import annotations

import argparse
import ast
import json
import re
import subprocess
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ALPHA = re.compile(r"0\.1\.0-alpha\.([1-9][0-9]*)")
NATIVE_PATH = "custom_components/pilotsuite_single_action"
NATIVE_SEMVER = re.compile(r"(?:0|[1-9][0-9]*)[.](?:0|[1-9][0-9]*)[.](?:0|[1-9][0-9]*)")
MARKERS = {
    "pilotsuite/config.yaml": r"^version:\s*(\S+)\s*$",
    "pilotsuite/pilotsuite/__init__.py": r'^VERSION = "([^"]+)"$',
    "pilotsuite/Dockerfile": r'^ARG BUILD_VERSION="([^"]+)"$',
    "pilotsuite/DOCS.md": r"^- Release: `([^`]+)`$",
}


def git(root: Path, *args: str) -> str:
    return subprocess.check_output(
        ["git", "-C", str(root), *args], text=True, stderr=subprocess.PIPE
    ).strip()


def inspect_release(root: Path, ref: str) -> dict:
    # Resolve once: subsequent reads cannot mix moving branch tips or working files.
    commit = git(root, "rev-parse", "--verify", "--end-of-options", f"{ref}^{{commit}}")
    read = lambda path: git(root, "show", f"{commit}:{path}")
    version = read("VERSION")
    if not ALPHA.fullmatch(version):
        raise ValueError("unsupported alpha version")
    for path, pattern in MARKERS.items():
        matches = re.findall(pattern, read(path), re.MULTILINE)
        if matches != [version]:
            raise ValueError(f"release marker mismatch: {path}")
    for path in ("CHANGELOG.md", "pilotsuite/CHANGELOG.md"):
        if not re.search(rf"^## \[{re.escape(version)}\] - \d{{4}}-\d{{2}}-\d{{2}}$",
                         read(path), re.MULTILINE):
            raise ValueError(f"missing versioned changelog: {path}")
    return {"version": version, "commit": commit,
            "tree": git(root, "rev-parse", f"{commit}^{{tree}}"),
            "app_tree": git(root, "rev-parse", f"{commit}:pilotsuite")}


def preflight(root: Path, candidate: str, published: str) -> dict:
    current = inspect_release(root, candidate)
    previous_commit = git(root, "rev-parse", "--verify", "--end-of-options",
                          f"{published}^{{commit}}")
    # Historical releases can have old marker defects; compare their canonical VERSION.
    previous_version = git(root, "show", f"{previous_commit}:VERSION")
    previous = ALPHA.fullmatch(previous_version)
    if not previous or int(ALPHA.fullmatch(current["version"])[1]) <= int(previous[1]):
        raise ValueError("candidate must be newer than the last published release")
    git(root, "merge-base", "--is-ancestor", previous_commit, current["commit"])
    return {"source_check": "passed", "candidate": current,
            "previous_release": {"version": previous_version, "commit": previous_commit},
            "deployment_authorized": False,
            "remaining_gates": ["exact-commit CI", "completed scoped backup and rollback",
                                "Store version/source match", "live and Ingress acceptance"]}



def inspect_native_source(root: Path, commit: str) -> dict | None:
    """Exact committed native tree/manifest or verified absent path."""
    listing = git(root, "ls-tree", commit, "--", NATIVE_PATH)
    if not listing:
        return None
    match = re.fullmatch(r"040000 tree ([a-f0-9]{40})\t" + re.escape(NATIVE_PATH), listing)
    if not match:
        raise ValueError("native product tree is not a regular Git tree")
    manifest_path = f"{NATIVE_PATH}/manifest.json"
    manifest_listing = git(root, "ls-tree", commit, "--", manifest_path)
    if not re.fullmatch(r"100(?:644|755) blob [a-f0-9]{40}\t" + re.escape(manifest_path), manifest_listing):
        raise ValueError("native manifest is missing or not a regular committed file")
    def unique_fields(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError("duplicate native manifest field")
            result[key] = value
        return result
    try:
        manifest = json.loads(git(root, "show", f"{commit}:{manifest_path}"), object_pairs_hook=unique_fields)
    except (ValueError, TypeError) as exc:
        raise ValueError("invalid native manifest") from exc
    if (type(manifest) is not dict or manifest.get("domain") != "pilotsuite_single_action"
            or type(manifest.get("version")) is not str or not NATIVE_SEMVER.fullmatch(manifest["version"])):
        raise ValueError("unsupported native manifest domain or version")
    return {"commit": commit, "tree": match[1], "version": manifest["version"]}


def check_source(root: Path, candidate: str, published: str) -> dict:
    """CI permits unchanged App/native trees, never silent version reuse."""
    current = inspect_release(root, candidate)
    previous_commit = git(root, "rev-parse", "--verify", "--end-of-options",
                          f"{published}^{{commit}}")
    previous_version = git(root, "show", f"{previous_commit}:VERSION")
    newer_app = current["version"] != previous_version
    if newer_app:
        result = preflight(root, current["commit"], previous_commit)
    else:
        git(root, "merge-base", "--is-ancestor", previous_commit, current["commit"])
        previous_tree = git(root, "rev-parse", f"{previous_commit}:pilotsuite")
        if current["app_tree"] != previous_tree:
            raise ValueError("changed application tree reuses a published version")
        result = {"source_check": "unchanged_published_application", "candidate": current,
                  "previous_release": {"version": previous_version, "commit": previous_commit},
                  "deployment_authorized": False}
    before = inspect_native_source(root, previous_commit)
    after = inspect_native_source(root, current["commit"])
    if before is None:
        # Legacy absent-both fixtures and a first component adoption are
        # distinct from a previous native tree being removed/reintroduced.
        # CI checks out complete history; shallow absence cannot attest this.
        if (git(root, "rev-parse", "--is-shallow-repository") != "false"
                or git(root, "log", "-1", "--full-history", "--format=%H", previous_commit, "--", NATIVE_PATH)):
            raise ValueError("native adoption or legacy absence cannot be confirmed from previous history")
        if after is None:
            return result
        if not newer_app:
            raise ValueError("new native product tree requires a newer App version")
        result["native_source_check"] = "first_adoption"
    else:
        if after is None:
            raise ValueError("native product removal is not a release")
        previous_number = tuple(map(int, before["version"].split(".")))
        candidate_number = tuple(map(int, after["version"].split(".")))
        changed = after["tree"] != before["tree"]
        if not newer_app and (changed or candidate_number != previous_number):
            raise ValueError("changed native product tree reuses a published App version")
        if candidate_number < previous_number or (changed and candidate_number <= previous_number):
            raise ValueError("changed native product tree requires a newer native version; rollback is not a release")
        result["native_source_check"] = "newer_version" if changed else "unchanged"
    result["candidate_native_source"] = after
    result["previous_native_source"] = before
    return result


def resolve_control_protocol(source: str) -> int:
    """Resolve one explicit literal advertisement, without importing native code."""
    try:
        tree = ast.parse(source)
    except SyntaxError as exc:
        raise ValueError("companion panel protocol mismatch") from exc
    nodes = list(ast.walk(tree))
    key = "pilotsuite_control_protocol"
    references = [node for node in nodes
                  if isinstance(node, ast.Constant) and node.value == key]
    advertised = [value for node in nodes if isinstance(node, ast.Dict)
                  for field, value in zip(node.keys, node.values)
                  if len(references) == 1 and field is references[0]]
    if len(advertised) != 1:
        raise ValueError("companion panel protocol mismatch")
    value = advertised[0]
    if isinstance(value, ast.Name) and value.id == "NATIVE_CONTROL_PROTOCOL":
        name = value.id
        # The only supported indirection is one unconditional, simple
        # module-level literal assignment. Multiple or nested writes, deletes,
        # import aliases and lexical shadowing are not an attested constant.
        definitions = [node for node in tree.body if isinstance(node, ast.Assign)
                       and len(node.targets) == 1
                       and isinstance(node.targets[0], ast.Name)
                       and node.targets[0].id == name]
        bindings = [node for node in nodes if (
            isinstance(node, ast.Name) and node.id == name
            and isinstance(node.ctx, (ast.Store, ast.Del))
        ) or (
            isinstance(node, ast.alias) and (node.asname or node.name.split(".")[0]) == name
        ) or (
            isinstance(node, ast.arg) and node.arg == name
        ) or (
            isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.ExceptHandler,
                              ast.MatchAs, ast.MatchStar)) and node.name == name
        ) or (
            isinstance(node, ast.MatchMapping) and node.rest == name
        )]
        if len(definitions) != 1 or bindings != definitions[0].targets:
            raise ValueError("companion panel protocol mismatch")
        if definitions[0].lineno >= value.lineno:
            raise ValueError("companion panel protocol mismatch")
        value = definitions[0].value
    if not isinstance(value, ast.Constant) or type(value.value) is not int or value.value < 1:
        raise ValueError("companion panel protocol mismatch")
    return value.value


def inspect_companion(root: Path, candidate: dict, expected_version: str, expected_protocol: int) -> dict:
    """Bind the companion shipped with the add-on to the exact candidate commit."""
    ref = candidate["commit"]
    path = "custom_components/pilotsuite_single_action"
    manifest = json.loads(git(root, "show", f"{ref}:{path}/manifest.json"))
    if (manifest.get("domain") != "pilotsuite_single_action"
            or manifest.get("version") != expected_version
            or not re.fullmatch(r"[0-9]+[.][0-9]+[.][0-9]+", expected_version)):
        raise ValueError("companion manifest/version mismatch")
    native = git(root, "show", f"{ref}:{path}/native.py")
    if expected_protocol < 1 or resolve_control_protocol(native) != expected_protocol:
        raise ValueError("companion panel protocol mismatch")
    return {"version": expected_version, "control_protocol": expected_protocol,
            "tree": git(root, "rev-parse", f"{ref}:{path}")}


def inspect_paired_documentation(root: Path, candidate: dict, *, native_changed: bool) -> None:
    """Current docs markers and version-bound generated copies on exact source.

    Full exact OpenAPI generation remains its existing independent CI check.
    An intentionally retained identical native tree is not a new native package.
    """
    ref, version = candidate["commit"], candidate["version"]
    read = lambda path: subprocess.check_output(
        ["git", "-C", str(root), "show", f"{ref}:{path}"], stderr=subprocess.PIPE).decode("utf-8")
    if re.findall(r"^> Dokumentation für PilotSuite (0[.]1[.]0-alpha[.][1-9][0-9]*)[.]", read("pilotsuite/DOCS.md"), re.M) != [version]:
        raise ValueError("paired release DOCS heading version mismatch")
    if re.findall(r'^PROJECT_WIKI_TARGET = "([^"]+)"$', read("pilotsuite/pilotsuite/workspace_api.py"), re.M) != [version]:
        raise ValueError("paired release Wiki target version mismatch")
    # Require exactly one current heading in each changelog, including malformed
    # duplicates. Historical headings/body contents need not be identical.
    current_heading = re.compile(rf"^## \[{re.escape(version)}\](?=[ \t]|$)[^\r\n]*$", re.M)
    date_heading = re.compile(rf"## \[{re.escape(version)}\] - ([0-9]{{4}}-[0-9]{{2}}-[0-9]{{2}})")
    dates = []
    for path in ("CHANGELOG.md", "pilotsuite/CHANGELOG.md"):
        headings = current_heading.findall(read(path))
        if len(headings) != 1:
            raise ValueError(f"paired release requires exactly one current changelog heading: {path}")
        match = date_heading.fullmatch(headings[0])
        if not match:
            raise ValueError(f"paired release invalid changelog date: {path}")
        try:
            dates.append(date.fromisoformat(match[1]))
        except ValueError as exc:
            raise ValueError(f"paired release invalid changelog date: {path}") from exc
    if dates[0] != dates[1]:
        raise ValueError("paired release changelog dates differ")
    if not native_changed:
        return
    native = "custom_components/pilotsuite_single_action"
    wiki = json.loads(read(f"{native}/project_wiki.json"))
    if (wiki.get("edition") != version or wiki.get("changelog") != read("CHANGELOG.md")
            or wiki.get("html") != read("pilotsuite/pilotsuite/web/project-wiki.html")):
        raise ValueError("paired release native Wiki source copy mismatch")
    api = json.loads(read(f"{native}/swagger_native/app-openapi.json"))
    if api.get("info", {}).get("version") != version:
        raise ValueError("paired release native API version mismatch")


def _app_only_source_result(root: Path, result: dict) -> dict:
    current = result["candidate"]
    if git(root, "ls-tree", current["commit"], "--", "custom_components", "hacs.json"):
        raise ValueError("App-only candidate still exposes native product or HACS delivery")
    inspect_paired_documentation(root, current, native_changed=False)
    return {**result, "target": "app-only", "native_installable": False,
            "native_publication_authorized": False, "publication_authorized": False}


def app_only_preflight(root: Path, candidate: str, published: str) -> dict:
    """Check one newer App release, not deployment or runtime acceptance."""
    return _app_only_source_result(root, preflight(root, candidate, published))


def check_app_source(root: Path, candidate: str, published: str, *, allow_unchanged: bool = True) -> dict:
    """Explicit ordinary App source comparison against the trusted event baseline.

    Same-version non-App changes are allowed only after retirement is complete.
    Historical Native/HACS paths in earlier commits are not current delivery.
    This is source-level evidence, not CI success or release authorization.
    """
    if type(allow_unchanged) is not bool:
        raise ValueError("invalid App source comparison mode")
    if git(root, "rev-parse", "--is-shallow-repository") != "false":
        raise ValueError("App-only source comparison needs complete history")
    current = inspect_release(root, candidate)
    previous = git(root, "rev-parse", "--verify", "--end-of-options", f"{published}^{{commit}}")
    version = git(root, "show", f"{previous}:VERSION")
    if current["version"] != version or not allow_unchanged:
        return app_only_preflight(root, current["commit"], previous)
    git(root, "merge-base", "--is-ancestor", previous, current["commit"])
    if current["app_tree"] != git(root, "rev-parse", f"{previous}:pilotsuite"):
        raise ValueError("changed application tree reuses a published version")
    if git(root, "ls-tree", previous, "--", "custom_components", "hacs.json"):
        raise ValueError("native retirement requires a newer App version")
    return _app_only_source_result(root, {
        "source_check": "unchanged_published_application", "candidate": current,
        "previous_release": {"version": version, "commit": previous},
        "deployment_authorized": False})

def paired_preflight(root: Path, candidate: str, published: str,
                     previous_native_source: str, expected_version: str, expected_protocol: int) -> dict:
    """Fail closed on changed native product bytes with a reused version."""
    result = preflight(root, candidate, published)
    companion = inspect_companion(root, result["candidate"], expected_version, expected_protocol)
    previous_commit = git(root, "rev-parse", "--verify", "--end-of-options",
                          f"{previous_native_source}^{{commit}}")
    path = "custom_components/pilotsuite_single_action"
    previous_manifest = json.loads(git(root, "show", f"{previous_commit}:{path}/manifest.json"))
    previous_version = previous_manifest.get("version")
    semver = re.compile(r"(?:0|[1-9][0-9]*)[.](?:0|[1-9][0-9]*)[.](?:0|[1-9][0-9]*)")
    if (previous_manifest.get("domain") != "pilotsuite_single_action"
            or not isinstance(previous_version, str) or not semver.fullmatch(previous_version)
            or not semver.fullmatch(expected_version)):
        raise ValueError("unsupported previous or candidate native manifest version")
    previous_tree = git(root, "rev-parse", f"{previous_commit}:{path}")
    previous_number = tuple(map(int, previous_version.split(".")))
    candidate_number = tuple(map(int, expected_version.split(".")))
    if candidate_number < previous_number or (candidate_number == previous_number and companion["tree"] != previous_tree):
        raise ValueError("changed native product tree requires a newer native version; rollback is not a release")
    git(root, "merge-base", "--is-ancestor", previous_commit, result["candidate"]["commit"])
    inspect_paired_documentation(root, result["candidate"], native_changed=companion["tree"] != previous_tree)
    result["companion"] = companion
    result["previous_native_source"] = {
        "version": previous_version, "commit": previous_commit, "tree": previous_tree}
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate", required=True, help="committed release candidate")
    parser.add_argument("--published", required=True, help="last published release commit, not installed version")
    parser.add_argument("--allow-unchanged", action="store_true",
                        help="CI only: allow identical published App and native product trees")
    parser.add_argument("--app-only", action="store_true", help="explicit current one-App source comparison")
    parser.add_argument("--companion-version", help="expected Core companion manifest version")
    parser.add_argument("--control-protocol", type=int, help="expected native panel protocol")
    parser.add_argument("--previous-native-source", help="previous verified canonical native source commit; not proof of installation or publication")
    args = parser.parse_args()
    paired = [args.companion_version, args.control_protocol, args.previous_native_source]
    if args.app_only and any(value is not None for value in paired):
        parser.error("App-only source comparison cannot be combined with paired arguments")
    if any(value is not None for value in paired) and (any(value is None for value in paired) or args.allow_unchanged):
        parser.error("paired release requires --companion-version, --control-protocol and --previous-native-source without --allow-unchanged")
    try:
        if args.app_only:
            result = check_app_source(ROOT, args.candidate, args.published, allow_unchanged=args.allow_unchanged)
        elif args.previous_native_source is not None:
            result = paired_preflight(ROOT, args.candidate, args.published, args.previous_native_source,
                                      args.companion_version, args.control_protocol)
        else:
            check = check_source if args.allow_unchanged else preflight
            result = check(ROOT, args.candidate, args.published)
    except (ValueError, subprocess.CalledProcessError) as exc:
        parser.exit(1, f"Release source check failed: {exc}\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
