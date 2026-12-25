"""Fixed-repository GitHub native release delivery; invoked only by trusted CI.

No tokens are read, printed or stored by this script. gh inherits the job's
normal GitHub authentication. All mutations are create-only except publishing
our exact verified draft. No force, delete, asset clobber or generic endpoint.
"""
import argparse
import json
from hashlib import sha256
import os
from pathlib import Path
import re
import subprocess
import tempfile
from time import sleep
from urllib.parse import quote

from native_release_intent import (ASSETS, REPOSITORY, SEMVER, exact_sha, need,
    publish_verified_draft, strict_json, validate_intent, verified_asset_pair)

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "repos/" + REPOSITORY
DELIVERY_STAGES = frozenset(("intent", "readback", "tag", "draft", "upload", "verify", "publish"))


def _failure_message(adapter):
    # Only local fixed vocabulary and a bounded numeric HTTP status. Never
    # interpolate an exception, request path, response body or stderr.
    stage = getattr(adapter, "stage", None)
    if type(stage) is not str or stage not in DELIVERY_STAGES:
        stage = "intent"
    status = getattr(adapter, "http_status", None)
    context = f"stage={stage}"
    if type(status) is int and 100 <= status <= 599:
        context += f", HTTP {status}"
    return f"Native release delivery failed closed ({context}); inspect verified release state before retry"


class GitHubNativeRelease:
    def __init__(self, commit, *, run=subprocess.run):
        need(exact_sha(commit), "invalid publication commit")
        self.commit = commit
        self.run = run
        self._stage("intent")

    def _stage(self, stage):
        self.stage = stage
        self.http_status = None

    def _call(self, *args):
        # Never pass shell strings or display gh stderr (it may contain private details).
        # A transport/binary-download failure must not inherit another call's status.
        self.http_status = None
        return self.run(["gh", "api", "--hostname", "github.com", *args],
                        stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False, timeout=60)

    def _json(self, path, *, method="GET", fields=(), missing=False, upload=None):
        args = ["--include", "--method", method, path, "-H", "Accept: application/vnd.github+json"]
        for name, value in fields:
            args += ["-F" if type(value) is bool else "-f", f"{name}={str(value).lower() if type(value) is bool else value}"]
        if upload is not None:
            args += ["-H", "Content-Type: application/octet-stream", "--input", str(upload)]
        result = self._call(*args)
        # gh --include returns final HTTP status and header section. Reject
        # ambiguity/transport errors, never interpret auth failure as absence.
        match = re.match(rb"HTTP/[0-9.]+ ([0-9]{3})[^\r\n]*\r?\n", result.stdout)
        need(match is not None, "GitHub response lacks an HTTP status")
        status = int(match[1])
        self.http_status = status if 100 <= status <= 599 else None
        parts = re.split(rb"\r?\n\r?\n", result.stdout, maxsplit=1)
        need(len(parts) == 2, "GitHub response lacks a complete header section")
        if missing and status == 404:
            return None
        need(result.returncode == 0 and status in (200, 201), f"GitHub API request failed (HTTP {status})")
        return json.loads(parts[1])

    @staticmethod
    def _id(value):
        need(type(value) is int and value > 0, "invalid GitHub object identity")
        return value

    @staticmethod
    def _tag(value):
        need(isinstance(value, str) and SEMVER.fullmatch(value), "invalid native version tag")
        return value

    def _pages(self, path):
        for page in range(1, 21):
            rows = self._json(f"{path}?per_page=100&page={page}")
            need(isinstance(rows, list) and len(rows) <= 100, "invalid GitHub listing")
            yield from rows
            if len(rows) < 100:
                return
        raise ValueError("GitHub listing exceeds bounded pagination")

    def main(self):
        self._stage("readback")
        row = self._json(PREFIX + "/git/ref/heads/main")
        obj = row.get("object", {})
        need(row.get("ref") == "refs/heads/main" and obj.get("type") == "commit" and exact_sha(obj.get("sha")),
             "invalid canonical main readback")
        return obj["sha"]

    def tag(self, name):
        self._stage("tag")
        name = self._tag(name)
        row = self._json(PREFIX+"/git/ref/tags/"+name, missing=True)
        if row is None:
            return None
        need(row.get("ref") == "refs/tags/"+name, "unexpected GitHub tag ref")
        obj = row.get("object", {})
        seen=set()
        for _ in range(5):
            oid = obj.get("sha")
            need(exact_sha(oid) and oid not in seen, "invalid or cyclic GitHub tag object")
            if obj.get("type") == "commit":
                return oid
            need(obj.get("type") == "tag", "native release tag is not a commit/tag")
            seen.add(oid)
            tagged = self._json(PREFIX+"/git/tags/"+oid)
            need(tagged.get("sha") == oid, "annotated tag object mismatch")
            obj = tagged.get("object", {})
        raise ValueError("annotated tag nesting exceeds bound")

    def create_tag(self, name, commit):
        self._stage("tag")
        name = self._tag(name)
        need(commit == self.commit and self.main() == commit and self.tag(name) is None,
             "native tag creation context changed")
        self._stage("tag")
        self._json(PREFIX+"/git/refs", method="POST", fields=(("ref","refs/tags/"+name),("sha",commit)))
        need(self.tag(name) == commit, "created native tag does not resolve to candidate")

    def release(self, tag):
        self._stage("draft")
        tag = self._tag(tag)
        rows = [row for row in self._pages(PREFIX+"/releases") if row.get("tag_name") == tag]
        need(len(rows) <= 1, "duplicate GitHub release for tag")
        if not rows:
            return None
        row=rows[0]
        need(type(row.get("draft")) is bool and row.get("target_commitish") == self.commit,
             "existing release target differs from exact candidate")
        return {"id":self._id(row.get("id")), "tag":tag, "draft":row["draft"]}

    def create_draft(self, tag, commit):
        self._stage("draft")
        tag = self._tag(tag)
        need(commit == self.commit and self.main() == commit and self.tag(tag) == commit and self.release(tag) is None,
             "native release draft creation context changed")
        self._stage("draft")
        row=self._json(PREFIX+"/releases", method="POST", fields=(
            ("tag_name",tag),("target_commitish",commit),("name","PilotSuite native "+tag),
            ("body","PilotSuite native integration. Exact tested source: "+commit),("draft",True),("prerelease",False)))
        need(row.get("draft") is True and row.get("tag_name") == tag and row.get("target_commitish") == commit,
             "created GitHub draft mismatch")
        ident=self._id(row.get("id"))
        for delay in (0, 0.25, 0.75, 1.5):
            if delay:
                sleep(delay)
            need(self._draft(ident) == tag, "created draft identity changed")
            listed=self.release(tag)
            if listed is None:
                continue
            need(listed == {"id":ident,"tag":tag,"draft":True}, "created draft listing differs")
            need(self.assets(ident) == {}, "unexpected newly created draft assets")
            return
        raise ValueError("created draft remains absent from bounded listing")

    def assets(self, ident):
        self._stage("verify")
        ident=self._id(ident); result={}
        for row in self._pages(f"{PREFIX}/releases/{ident}/assets"):
            name=row.get("name")
            need(isinstance(name,str) and name not in result and row.get("state") == "uploaded",
                 "duplicate or incomplete release asset")
            ident_value=self._id(row.get("id"))
            need(ident_value not in result.values(), "duplicate release asset identity")
            result[name]=ident_value
        return result

    def download(self, asset):
        self._stage("verify")
        result=self._call("--method","GET",f"{PREFIX}/releases/assets/{self._id(asset)}",
                          "-H","Accept: application/octet-stream")
        need(result.returncode == 0, "GitHub asset redownload failed")
        return result.stdout

    def _draft(self, ident):
        self._stage("draft")
        ident=self._id(ident)
        row=self._json(f"{PREFIX}/releases/{ident}")
        tag=self._tag(row.get("tag_name"))
        need(row.get("id") == ident and row.get("draft") is True and row.get("target_commitish") == self.commit
             and self.main() == self.commit and self.tag(tag) == self.commit, "release draft context changed")
        return tag

    def upload_missing(self, ident, name, data):
        self._stage("upload")
        need(name in ASSETS and isinstance(data,bytes) and data, "invalid native upload")
        self._draft(ident)
        need(name not in self.assets(ident), "asset already exists; overwrite forbidden")
        self._stage("upload")
        with tempfile.TemporaryDirectory(prefix="pilotsuite-release-upload-") as temp:
            file=Path(temp)/name; file.write_bytes(data)
            endpoint=f"https://uploads.github.com/{PREFIX}/releases/{self._id(ident)}/assets?name={quote(name)}"
            row=self._json(endpoint,method="POST",upload=file)
        need(row.get("name") == name and row.get("state") == "uploaded" and row.get("size") == len(data),
             "GitHub upload receipt mismatch")
        self._id(row.get("id"))

    def publish_draft(self, ident, expected):
        self._stage("verify")
        self._draft(ident)
        need(set(expected) == ASSETS and self.assets(ident) == {name:row[0] for name,row in expected.items()},
             "draft asset identities changed before publish")
        for asset_id,data in expected.values():
            need(self.download(asset_id) == data, "draft asset bytes changed before publish")
        self._draft(ident)
        need(self.assets(ident) == {name:row[0] for name,row in expected.items()},
             "draft asset identities changed after final byte verification")
        self._stage("publish")
        row=self._json(f"{PREFIX}/releases/{self._id(ident)}",method="PATCH",fields=(("draft",False),))
        need(row.get("id") == ident and row.get("draft") is False, "GitHub draft publication receipt mismatch")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--asset",type=Path,required=True)
    parser.add_argument("--receipt",type=Path,required=True)
    args=parser.parse_args()
    adapter=None
    try:
        candidate=os.environ["GITHUB_SHA"]
        event=strict_json(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
        needs=strict_json(os.environ["PILOTSUITE_RELEASE_NEEDS"])
        adapter=GitHubNativeRelease(candidate)
        event_name=os.environ["GITHUB_EVENT_NAME"]
        current_main=adapter.main()
        adapter._stage("intent")
        intent=validate_intent(ROOT,event,event_name=event_name,candidate=candidate,
                               current_main=current_main,needs=needs)
        if intent is None or not intent.native_changed:
            print("No new native release intent; no publication")
            return
        adapter._stage("verify")
        assets=verified_asset_pair(intent,args.asset,args.receipt)
        def verify(confirmed, pair):
            adapter._stage("verify")
            need(confirmed == intent and pair == verified_asset_pair(intent,args.asset,args.receipt),
                 "exact release source/asset pair changed")
        outcome=publish_verified_draft(intent,assets,adapter=adapter,verify=verify)
        release=adapter.release(intent.native_version)
        need(release is not None and release["draft"] is False,"published release readback unavailable")
        final_ids=adapter.assets(release["id"])
        need(set(final_ids) == ASSETS and adapter.tag(intent.native_version) == intent.commit
             and all(adapter.download(ident) == assets[name] for name,ident in final_ids.items()),
             "final published asset readback differs")
        print(json.dumps({"native_release":outcome,"native_version":intent.native_version,
                          "commit":intent.commit,"release_id":release["id"],"asset_ids":final_ids,
                          "asset_sha256":{name:sha256(data).hexdigest() for name,data in assets.items()}}))
    except (ValueError, KeyError, TypeError, AttributeError, subprocess.SubprocessError, OSError):
        # Do not expose subprocess stderr, event data, credential context, or
        # remote response bodies. Failure remains visible through the CI exit.
        raise SystemExit(_failure_message(adapter)) from None


if __name__ == "__main__":
    main()
