"""Opt-in, offline App-only evidence. No delivery adapter, network or CLI side effects."""
import hashlib
import json
from pathlib import Path
import re
import subprocess

from release_preflight import ALPHA, app_only_preflight, git


REPOSITORY = "GreenhillEfka/pilotsuite"
INTENT = "docs/RELEASE_INTENT.json"
FIELDS = {"schema", "target", "mode", "version", "previous_app_source", "app_tree"}
JOBS = {"test": "test", "container": "container", "browser": "browser",
        "mobile-webkit": "Zone operation and navigation on WebKit",
        "source": "Reproducible source checkout", "protocol": "Disposable Home Assistant protocol"}
JOB_FIELDS = {"name", "id", "run_id", "run_attempt", "head_sha", "status", "conclusion"}

# Only these existing non-installable, source/UX evidence artifacts are
# admitted by the App-only workflow source boundary. Historical native ZIP
# build/install/upgrade fixtures may execute locally, but never upload the
# native package or receipt as an installable artifact. New upload sinks need
# explicit review; this is not a general shell/action security proof.
EVIDENCE_UPLOADS = {
    "browser": {"name": "usability-review", "path": "ui-review/*.png", "retention-days": 7},
    "source": {"name": "source-checkout", "path": "source-evidence/*", "retention-days": 1,
               "if-no-files-found": "error"},
}



def require(ok, error):
    if not ok:
        raise ValueError(error)


def parse(raw):
    require(type(raw) is str, "raw JSON evidence required")

    def unique(items):
        result = dict(items)
        require(len(result) == len(items), "duplicate JSON field")
        return result

    def invalid(_):
        raise ValueError("invalid JSON constant")

    return json.loads(raw, object_pairs_hook=unique, parse_constant=invalid)


def oid(value):
    return type(value) is str and re.fullmatch("[0-9a-f]{40}", value) and value != "0" * 40


def positive(value):
    return type(value) is int and value > 0


def checked_jobs(needs, rows, run_id, attempt, candidate):
    require(positive(run_id) and positive(attempt), "invalid workflow run")
    require(type(needs) is dict and needs.keys() == JOBS.keys() and all(
        type(v) is dict and v.keys() <= {"result", "outputs"} and v.get("result") == "success"
        and v.get("outputs", {}) == {} for v in needs.values()), "six exact successful needs required")
    require(type(rows) is list and len(rows) == len(JOBS), "six job records required")
    by_name = {}
    for row in rows:
        require(type(row) is dict and row.keys() == JOB_FIELDS and row["name"] in JOBS.values()
                and row["name"] not in by_name and positive(row["id"]) and row["id"] not in by_name.values()
                and positive(row["run_id"]) and row["run_id"] == run_id
                and positive(row["run_attempt"]) and row["run_attempt"] == attempt
                and row["head_sha"] == candidate and row["status"] == "completed"
                and row["conclusion"] == "success", "foreign, duplicate or unsuccessful CI job")
        by_name[row["name"]] = row["id"]
    return {key: by_name[name] for key, name in JOBS.items()}



def validate_app_workflow_yaml(raw):
    """Known one-App CI source boundary, not a proof of test execution.

    The existing six gate IDs and names are closed. Native historical ZIP
    tests may remain inside the WebKit gate in disposable local fixtures;
    an active Native publication job, its known delivery command, or
    an unreviewed upload-artifact sink may not.
    """
    import yaml

    require(type(raw) is bytes and raw, "committed workflow bytes required")

    class ClosedLoader(yaml.SafeLoader):
        def construct_mapping(self, node, deep=False):
            result = {}
            for key_node, value_node in node.value:
                key = self.construct_object(key_node, deep=deep)
                require(type(key) is str and key not in result,
                        "duplicate or invalid workflow key")
                result[key] = self.construct_object(value_node, deep=deep)
            return result

    # PyYAML's default YAML 1.1 resolver treats unquoted "on" as True.
    # GitHub workflow keys use YAML 1.2 boolean spelling: only true/false.
    # Copy each resolver list so this local schema cannot alter SafeLoader
    # globally (other historical checks deliberately use their own loaders).
    boolean_tag = "tag:yaml.org,2002:bool"
    ClosedLoader.yaml_implicit_resolvers = {
        first: [(tag, pattern) for tag, pattern in entries if tag != boolean_tag]
        for first, entries in yaml.SafeLoader.yaml_implicit_resolvers.items()
    }
    ClosedLoader.add_implicit_resolver(boolean_tag, re.compile(r"^(?:true|false)$", re.I), list("tTfF"))

    try:
        # Current reviewed workflow does not use aliases. Do not let a
        # duplicated/merged mapping hide an extra delivery job.
        require(not any(isinstance(token, (yaml.tokens.AnchorToken, yaml.tokens.AliasToken))
                        for token in yaml.scan(raw, Loader=yaml.SafeLoader)),
                "workflow aliases are not admitted")
        workflow = yaml.load(raw, Loader=ClosedLoader)
    except (yaml.YAMLError, TypeError, UnicodeError) as exc:
        raise ValueError("invalid App-only workflow YAML") from exc
    require(type(workflow) is dict and workflow.get("name") == "CI"
            and workflow.get("permissions") == {"contents": "read"},
            "App-only workflow requires read-only CI permissions")
    jobs = workflow.get("jobs")
    require(type(jobs) is dict and jobs.keys() == JOBS.keys(),
            "App-only workflow requires exactly the six gates, no delivery job")
    evidence_uploads = set()
    for key, name in JOBS.items():
        job = jobs[key]
        require(type(job) is dict and job.get("name", key) == name
                and job.get("permissions", {"contents": "read"}) == {"contents": "read"}
                and type(job.get("runs-on")) is str and bool(job["runs-on"])
                and type(job.get("steps")) is list and bool(job["steps"]),
                "invalid App-only gate definition")
        for step in job["steps"]:
            require(type(step) is dict and sum(k in step for k in ("run", "uses")) == 1
                    and type(step.get("run", step.get("uses"))) is str
                    and bool(step.get("run", step.get("uses"))),
                    "invalid App-only gate step")
            action = step.get("uses", "")
            if action.casefold() == "actions/upload-artifact" or action.casefold().startswith("actions/upload-artifact@"):
                allowed = EVIDENCE_UPLOADS.get(key)
                actual = step.get("with")
                require(action == "actions/upload-artifact@v4" and allowed is not None
                        and key not in evidence_uploads and type(actual) is dict
                        and actual.keys() == allowed.keys()
                        and all(type(actual[field]) is type(expected) and actual[field] == expected
                                for field, expected in allowed.items()),
                        "App-only workflow contains unreviewed artifact upload")
                evidence_uploads.add(key)

    # This rejects the known active Native publisher even if moved into a
    # gate. It is not a generic proof about arbitrary scripts or shell code.
    def no_native_delivery(value):
        if type(value) is str:
            return ("native_release_github.py" not in value
                    and "native-release-delivery" not in value)
        if type(value) is dict:
            return all(no_native_delivery(k) and no_native_delivery(v) for k, v in value.items())
        if type(value) is list:
            return all(no_native_delivery(v) for v in value)
        return True

    require(no_native_delivery(workflow), "active Native publisher is forbidden")
    return dict(JOBS)


def verify_app_workflow_source(root, candidate):
    """Bind the exact reviewed CI path to this committed source, offline."""
    listing = git(root, "ls-tree", "-r", candidate, "--", ".github/workflows")
    match = re.fullmatch(r"100644 blob ([0-9a-f]{40})\t\.github/workflows/ci\.yml", listing)
    require(match, "App-only candidate requires exactly one regular CI workflow")
    blob = match[1]
    raw = subprocess.check_output(["git", "-C", str(root), "cat-file", "blob", blob],
                                  stderr=subprocess.PIPE)
    validate_app_workflow_yaml(raw)
    require(hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest() == blob,
            "committed CI workflow object differs")
    return {"workflow_blob": blob, "workflow_sha256": hashlib.sha256(raw).hexdigest()}


def read_intent(root, candidate, before):
    entry = git(root, "ls-tree", candidate, "--", INTENT)
    previous = git(root, "ls-tree", before, "--", INTENT)
    regular = re.compile(r"100644 blob ([0-9a-f]{40})\t" + re.escape(INTENT))
    match = regular.fullmatch(entry)
    require(match and entry != previous and (not previous or regular.fullmatch(previous)),
            "new regular intent required")
    blob = match[1]
    size = int(git(root, "cat-file", "-s", blob))
    require(0 < size <= 2048, "oversized or empty intent")
    raw = subprocess.check_output(["git", "-C", str(root), "cat-file", "blob", blob], stderr=subprocess.PIPE)
    require(len(raw) == size, "intent size mismatch")
    marker = parse(raw.decode("utf-8"))
    require(type(marker) is dict and marker.keys() == FIELDS and marker["schema"] == "pilotsuite-release-intent/2"
            and marker["target"] == "app-only" and marker["mode"] == "manual"
            and type(marker["version"]) is str and ALPHA.fullmatch(marker["version"])
            and oid(marker["previous_app_source"]) and oid(marker["app_tree"]), "invalid App-only intent")
    return marker, blob


def verify_app_checkout(root: Path):
    # Compare raw bytes. Deliberately omit --exclude-standard: ignored files can enter COPY.
    for args, expected, reason in (
        (("rev-parse", "--is-shallow-repository"), b"false\n", "complete history required"),
        (("ls-files", "--others", "-z", "--", ":(top,literal)pilotsuite"), b"", "unclean App context"),
    ):
        result = subprocess.run(["git", "-C", str(root), "--no-optional-locks", *args], capture_output=True)
        require(result.returncode == 0 and result.stderr == b"" and result.stdout == expected, reason)


def app_release_evidence(root: Path, *, event_name, event_json, workflow_ref, candidate, expected_tree,
                         current_main, previous_app_source, run_id, run_attempt, needs_json, jobs_json):
    """Check trusted runner inputs against committed App data in a complete local checkout.

    The caller supplies the push and needs directly from Actions, independent main,
    published-source and checkout evidence, and the seven JOB_FIELDS projected
    from each official job of this run attempt. This function cannot authenticate
    caller-supplied evidence or authorize deployment. Untracked inputs are
    checked only inside the pilotsuite/ build context, including ignored files.
    """
    event = parse(event_json)
    require(event_name == "push" and type(event) is dict and type(event.get("repository")) is dict
            and event["repository"].get("full_name") == REPOSITORY and event.get("ref") == "refs/heads/main"
            and workflow_ref == REPOSITORY + "/.github/workflows/ci.yml@refs/heads/main"
            and all(event.get(k) is False for k in ("forced", "created", "deleted")), "untrusted main push")
    before = event.get("before")
    require(all(oid(x) for x in (candidate, expected_tree, before, previous_app_source))
            and before != candidate and candidate == current_main == event.get("after"), "stale push or source")
    jobs = checked_jobs(parse(needs_json), parse(jobs_json), run_id, run_attempt, candidate)
    try:
        require(git(root, "rev-parse", "HEAD") == candidate, "wrong checkout")
        require(not git(root, "for-each-ref", "--count=1", "--format=%(objectname)", "refs/replace/"),
                "unverified replacement objects")
        marker, blob = read_intent(root, candidate, before)
        require(marker["previous_app_source"] == previous_app_source, "wrong published source")
        git(root, "merge-base", "--is-ancestor", previous_app_source, before)
        for ref in (before, previous_app_source):
            require(git(root, "cat-file", "-t", ref) == "commit", "prior source must be a commit")
        for path in ("pilotsuite", "VERSION"):
            require(git(root, "rev-parse", f"{previous_app_source}:{path}") ==
                    git(root, "rev-parse", f"{before}:{path}"), "stale previous product")
        current = app_only_preflight(root, candidate, before)["candidate"]
        workflow = verify_app_workflow_source(root, candidate)
        require(current["commit"] == candidate and current["tree"] == expected_tree
                and current["app_tree"] == marker["app_tree"] and current["version"] == marker["version"],
                "App intent and candidate differ")
        git(root, "--no-optional-locks", "diff", "--quiet", "--no-ext-diff", "--no-textconv", candidate, "--")
        verify_app_checkout(root)
        require(git(root, "rev-parse", "HEAD") == candidate, "checkout moved")
    except subprocess.CalledProcessError as exc:
        raise ValueError("unverified committed source or checkout") from exc
    return {**current, **workflow, "target": "app-only", "intent_blob": blob, "before": before,
            "previous_app_source": previous_app_source, "workflow_ref": workflow_ref,
            "run_id": run_id, "run_attempt": run_attempt, "jobs": jobs,
            "native_installable": False, "native_publication_authorized": False,
            "publication_authorized": False, "deployment_authorized": False}


if __name__ == "__main__":
    raise SystemExit("Use app_release_evidence() with independent trusted run inputs")
