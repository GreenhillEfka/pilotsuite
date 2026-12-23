"""Approved regular source members for native PilotSuite ZIP and source identity."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import stat

DOMAIN = "pilotsuite_single_action"
PREFIX = f"custom_components/{DOMAIN}/"
LICENSE_FILES = {"swagger_native/LICENSE", "swagger_native/NOTICE"}
BINARY_ASSETS = {"brain-anatomy-vertices-v1.bin", "brain-anatomy-indices-v1.bin"}
REVIEWED_DATA_SHA256 = {
    "brain-anatomy-vertices-v1.bin": "749f588dab9b974fb14cdf76f29dd07b684c7f23d1096719194ef1866aed0d4b",
    "brain-anatomy-indices-v1.bin": "b7ae8e0c05e43c7ce2118315cbc445e38ec66bd1a7b7e28d0469ce58fe4d850d",
    "brain-anatomy-segments-v1.json": "ceedc98fc666f9a9ea5bb1aa06cb33e4d25ab83fdf8e68f3e071806c0a07cd96",
    "brain-anatomy-attribution-v1.txt": "23234ed93c5a7cb69a5fbceb537137831dec55f8a97bf16b58c623885ae07a4d",
}
_inventory = json.loads(Path(__file__).with_name("native_package_members.json").read_text(encoding="utf-8"))
if not isinstance(_inventory, list) or not all(isinstance(name, str) for name in _inventory) or sorted(set(_inventory)) != _inventory:
    raise ValueError("native package member list must be sorted and unique")
REQUIRED = frozenset(_inventory)
# Frozen sorted newline-delimited member-name digest from the exact previous
# 199-member inventory. Only this committed predecessor has a historical path;
# future new current members must not invalidate its byte-identical ZIP.
HISTORICAL_INVENTORIES = {
    "af1d0e2ec67f8cabd668e11175ad3e2a0d51ed65":
        (199, "77dacf0e29d0f048e20fef6ae0c1270d49d20edfcc0e860ec26500550821faa2"),
}
DIRECTORIES = {str(parent) for name in REQUIRED for parent in PurePosixPath(name).parents if str(parent) != "."}


def classify(name):
    """Classify by exact root-relative file path, not extension alone."""
    member = PurePosixPath(name)
    if (str(member) != name or member.is_absolute() or "\\" in name or
            any(part == ".." or part.startswith(".") for part in member.parts) or name not in REQUIRED):
        raise ValueError(f"unlisted native package member: {name}")
    if member.suffix == ".py" or name in {"manifest.json", "services.yaml"}:
        return "backend"
    if member.suffix in {".js", ".css", ".json", ".txt"} or name in BINARY_ASSETS or name in LICENSE_FILES:
        return "frontend"
    raise ValueError(f"unsupported native package member type: {name}")


def member_name(path):
    if not path.startswith(PREFIX):
        raise ValueError(f"outside integration: {path}")
    name = path.removeprefix(PREFIX)
    classify(name)
    return name


def validate_records(records, *, historical_commit=None):
    for name in records:
        classify(name)
    if historical_commit is None:
        missing = REQUIRED - records.keys()
        if missing:
            raise ValueError(f"missing native package members: {sorted(missing)}")
    else:
        expected = HISTORICAL_INVENTORIES.get(historical_commit)
        if expected is None:
            raise ValueError("unsupported historical native package inventory")
        fingerprint = hashlib.sha256("\n".join(sorted(records)).encode()).hexdigest()
        if (len(records), fingerprint) != expected:
            raise ValueError("historical native package inventory differs")
    for name, digest in REVIEWED_DATA_SHA256.items():
        if hashlib.sha256(records[name]).hexdigest() != digest:
            raise ValueError(f"unreviewed data asset bytes: {name}")
    return records


def collect_worktree(root):
    source = root / PREFIX
    if any(not stat.S_ISDIR(path.lstat().st_mode) for path in (source.parent,source)):
        raise ValueError("native source root must be a regular directory")
    records = {}

    def walk(directory):
        for path in directory.iterdir():
            mode = path.lstat().st_mode
            name = path.relative_to(source).as_posix()
            if stat.S_ISDIR(mode):
                if path.name == "__pycache__":
                    # Python generates this after the test runner imports code.
                    # Never follows a symlink or puts these files in the ZIP.
                    continue
                if name not in DIRECTORIES:
                    raise ValueError(f"unlisted native package directory: {name}")
                walk(path)
            elif stat.S_ISREG(mode):
                classify(name)
                records[name] = path.read_bytes()
            else:
                raise ValueError(f"native package member is not a regular file: {name}")

    walk(source)
    return validate_records(records)
