"""Approved regular source members for native PilotSuite ZIP and source identity."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import stat

DOMAIN = "pilotsuite_single_action"
PREFIX = f"custom_components/{DOMAIN}/"
LICENSE_FILES = {"swagger_native/LICENSE", "swagger_native/NOTICE"}
BINARY_ASSETS = {
    "brain-anatomy-vertices-v1.bin", "brain-anatomy-indices-v1.bin",
    "brain-volume-r48-v1-overview.indices.bin",
    "brain-volume-r48-v1-overview.vertices.bin",
    "brain-volume-r48-v1-slot-0.indices.bin",
    "brain-volume-r48-v1-slot-0.vertices.bin",
    "brain-volume-r48-v1-slot-1.indices.bin",
    "brain-volume-r48-v1-slot-1.vertices.bin",
    "brain-volume-r48-v1-slot-10.indices.bin",
    "brain-volume-r48-v1-slot-10.vertices.bin",
    "brain-volume-r48-v1-slot-11.indices.bin",
    "brain-volume-r48-v1-slot-11.vertices.bin",
    "brain-volume-r48-v1-slot-12.indices.bin",
    "brain-volume-r48-v1-slot-12.vertices.bin",
    "brain-volume-r48-v1-slot-2.indices.bin",
    "brain-volume-r48-v1-slot-2.vertices.bin",
    "brain-volume-r48-v1-slot-3.indices.bin",
    "brain-volume-r48-v1-slot-3.vertices.bin",
    "brain-volume-r48-v1-slot-4.indices.bin",
    "brain-volume-r48-v1-slot-4.vertices.bin",
    "brain-volume-r48-v1-slot-5.indices.bin",
    "brain-volume-r48-v1-slot-5.vertices.bin",
    "brain-volume-r48-v1-slot-6.indices.bin",
    "brain-volume-r48-v1-slot-6.vertices.bin",
    "brain-volume-r48-v1-slot-7.indices.bin",
    "brain-volume-r48-v1-slot-7.vertices.bin",
    "brain-volume-r48-v1-slot-8.indices.bin",
    "brain-volume-r48-v1-slot-8.vertices.bin",
    "brain-volume-r48-v1-slot-9.indices.bin",
    "brain-volume-r48-v1-slot-9.vertices.bin",
}
HISTORICAL_REVIEWED_DATA_SHA256 = {
    "brain-anatomy-vertices-v1.bin": "749f588dab9b974fb14cdf76f29dd07b684c7f23d1096719194ef1866aed0d4b",
    "brain-anatomy-indices-v1.bin": "b7ae8e0c05e43c7ce2118315cbc445e38ec66bd1a7b7e28d0469ce58fe4d850d",
    "brain-anatomy-segments-v1.json": "ceedc98fc666f9a9ea5bb1aa06cb33e4d25ab83fdf8e68f3e071806c0a07cd96",
    "brain-anatomy-attribution-v1.txt": "23234ed93c5a7cb69a5fbceb537137831dec55f8a97bf16b58c623885ae07a4d",
}
# Current reviewed exact inventory, separate from the frozen predecessor.
REVIEWED_DATA_SHA256 = {
    **HISTORICAL_REVIEWED_DATA_SHA256,
    "brain-volume-r48-v1-attribution.txt": "92c61726b1c7ec708a803c69a9f82a07be842efd48baa298c640c33bdbc428c8",
    "brain-volume-r48-v1-manifest.json": "e0e3b8991b80c711c8542e8c59aac8bdb49e0fbce0cbcd9fb29487fea0092a20",
    "brain-volume-r48-v1-overview.indices.bin": "b8f93075fa47644f3845294d6872e364280c1279b139d504b7d481c1c431dfff",
    "brain-volume-r48-v1-overview.ranges.json": "6c1b6574e9f0c171de78bbf4a1766c0330b97d26cdc094dbb5b66697e662e3eb",
    "brain-volume-r48-v1-overview.vertices.bin": "96972d4fd20bcdc8d17267868c5c3e34b00ba9d588d42e866087de454a20b374",
    "brain-volume-r48-v1-slot-0.indices.bin": "4a8ef2ce15827e2fb1b233b6b5126d3f72e6a164a159d2832fdd4b729db41690",
    "brain-volume-r48-v1-slot-0.ranges.json": "02ce2113667d43260f2a099f2911ce1b54568f806698773451fd62ef70b7769f",
    "brain-volume-r48-v1-slot-0.vertices.bin": "a28209076b9f9969b26fde18132cef991623c6306f2462fb33b547145b983dd5",
    "brain-volume-r48-v1-slot-1.indices.bin": "ba066dc4896dec8ce79876e5fb26527303aa25f40a6717242c60f804d2d51158",
    "brain-volume-r48-v1-slot-1.ranges.json": "149aa2c8c98334ec2d61050041486e7e6373c6d974108f40ca3975657a79eb30",
    "brain-volume-r48-v1-slot-1.vertices.bin": "458209d0f46eff663136f00f8f201a52da1de70a3a3cbd6b51ade27f871892bc",
    "brain-volume-r48-v1-slot-10.indices.bin": "bb46eb5fc0cf5e9d606562b6217ad8f61c03de5c84069df123cd1778d823c3ca",
    "brain-volume-r48-v1-slot-10.ranges.json": "c8bc0fbec48562400b2bbc257a9b7a02c217aea28de80e74bfdb682797b90505",
    "brain-volume-r48-v1-slot-10.vertices.bin": "f8894a942fa73ec8bcc68a8974dad55af673378f9f6963e8d9793ff11f94d398",
    "brain-volume-r48-v1-slot-11.indices.bin": "1302a86fd2daee688329f90921aa70a157c1049a4ddc1c5566bd6ad831d29619",
    "brain-volume-r48-v1-slot-11.ranges.json": "e2a19f57e12bc2ee5c1dca0bafabc8d5fb7bd983c42c37d50e69534f0af911f3",
    "brain-volume-r48-v1-slot-11.vertices.bin": "688a051715f41a8bc98424e2a0cf8fd45faa9f8af367c32c5483a46d8bbe9482",
    "brain-volume-r48-v1-slot-12.indices.bin": "1ba945b3e143a1ccd213026bda2241d5589bcab1a097a1df03eb3b46e06c109b",
    "brain-volume-r48-v1-slot-12.ranges.json": "1bff59b4e64407e1f678b5515328fe6922a0c62e55de7a2ffebbe6821e037b41",
    "brain-volume-r48-v1-slot-12.vertices.bin": "a32f32440f1bd66ba37b905086b08db21b95383eac5652be78d0a99e022d7c67",
    "brain-volume-r48-v1-slot-2.indices.bin": "fe22a09284b76438fbd2f7cd64fd369c56a09d82b649cf54d30439c51557813a",
    "brain-volume-r48-v1-slot-2.ranges.json": "6fa1fdb7671b4479e0d2ee07a02eeed3939b1e27867b6604f9ef4d51f65bc4a8",
    "brain-volume-r48-v1-slot-2.vertices.bin": "1dad381a381a49e7b807e4d17cc21f675f936aa9ac65bacaa1e5faf92b46895f",
    "brain-volume-r48-v1-slot-3.indices.bin": "b0416c626ca6a759e637aa43a2f8cd3dd6b1b56f526712732c0fe31decd4ff8b",
    "brain-volume-r48-v1-slot-3.ranges.json": "0ea324be97f087a4ee29e277042e9e041cd14c17ae2872e0b696519069490d9f",
    "brain-volume-r48-v1-slot-3.vertices.bin": "5e0d7d96b296b79b265f9584d4c4f1fc99923ae29fc9913ef73c5b18eee96b73",
    "brain-volume-r48-v1-slot-4.indices.bin": "e4103e120e3ea536f664a790014ff6524d948ddcc90eb1a988d27ad5acecefab",
    "brain-volume-r48-v1-slot-4.ranges.json": "daa3ff4a6c0687dfd47799e82745d83e8c9fef4b4554ddb0a7221369fdcf63a8",
    "brain-volume-r48-v1-slot-4.vertices.bin": "b07cc11310482b45fdb7c922f7fc3faa03616b358fa04bf7445bbbf859fcc151",
    "brain-volume-r48-v1-slot-5.indices.bin": "42243d29fb2d84be91a50c0b9b7cbd7fe69978b6938e5898e144ae9224bf53f6",
    "brain-volume-r48-v1-slot-5.ranges.json": "2ce59efb4e687a54a4d94089946263d2874510b96ffc2d7b785ec3765d967977",
    "brain-volume-r48-v1-slot-5.vertices.bin": "b014ff1881856d84f51b2b11c99cf23bae5ca7bfaf5d524db8b23df841293f50",
    "brain-volume-r48-v1-slot-6.indices.bin": "b031eeb350d211bb782a502b523ea1fa93fb2559be7e22e3f8ce8bf7c684cf9f",
    "brain-volume-r48-v1-slot-6.ranges.json": "951ebc3e350a1c21a91e2b678c4daaa05a397b64ca2b77abe85a960b2df8610f",
    "brain-volume-r48-v1-slot-6.vertices.bin": "fff356843164d092f3cc712e5fbea25719e08601565ea8e8e01dbb5980ddc437",
    "brain-volume-r48-v1-slot-7.indices.bin": "3c63479b3478d352493df079aeeaed6f86d04e6d04d870d79e64929dec3dfff2",
    "brain-volume-r48-v1-slot-7.ranges.json": "feedbcf48252a52a5c4921641dcc73c77fb3411228a165483a01d41f7b83583d",
    "brain-volume-r48-v1-slot-7.vertices.bin": "f0e321227b0a5cacfeb053610d77bd2b9094713cbc3b955cee7353c0d9a72f41",
    "brain-volume-r48-v1-slot-8.indices.bin": "c4467603894e3f4772b2ee6c1380082c28ee4bddd62582d2580601afb5310357",
    "brain-volume-r48-v1-slot-8.ranges.json": "9821c5e9936211636044477f26728cdd9c7cb38f1d24ab1571b8f2c44e409b00",
    "brain-volume-r48-v1-slot-8.vertices.bin": "42c9381120213e82f08b20c470d84467392dd903419ed63c50ca4d10170983a2",
    "brain-volume-r48-v1-slot-9.indices.bin": "74b7bb8cfd2550f89c8b5776443cfaf9c01eda2b9cf89c2e7184a26ca575e423",
    "brain-volume-r48-v1-slot-9.ranges.json": "bb724da132aa442d1375e7168f87d522a325c23d6902fff3b0f37b3d5bff901e",
    "brain-volume-r48-v1-slot-9.vertices.bin": "ec95ed54e10f9e5dfc270b1308db972a7ace5c6e7f50b0b3a346340109a7c7f2",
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
    data_pins = HISTORICAL_REVIEWED_DATA_SHA256 if historical_commit is not None else REVIEWED_DATA_SHA256
    for name, digest in data_pins.items():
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
