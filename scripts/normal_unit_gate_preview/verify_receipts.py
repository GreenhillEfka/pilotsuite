"""Source-only structural unit receipt verifier; never an official release gate.

Normal-gate custody must independently qualify the actual producers, source
materializations, test selectors, interpreter and raw logs. This verifier
accepts only a sealed private ledger, proves coverage/receipt integrity, and
always returns HOLD at the CLI even when the complete structure is valid.
"""
from __future__ import annotations

from collections import Counter
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import sys

MANIFEST_SHA = "124f4a5f2244f106817379697b101d37e9f7b745024b3a99451e7f8abf8e4571"
TRANSITION_POLICY_SHA = "fef80a2cd615cb387468a9e7a778ef208efd41baf336e1a0c1b98d00a1679bb9"
LEGACY_PATH_SHA = "b93309e9a96b3ccbd2af76da220aea2e88af5079f6ee9f596e2ee1b54a7cf7b2"
CURRENT_PATH_SHA = "98add12a3b317d66e66a07dee2a5ef2771339800914e5a4078b8893dcd8447f8"
SEAL_SCHEMA = "pilotsuite-normal-unit-receipt-seal/3"
LIMIT_JSON = 16 * 1024 * 1024
LIMIT_LOG = 64 * 1024 * 1024
LIMIT_TOTAL_LOG = 256 * 1024 * 1024
LIMIT_CONTEXTS = 64
HEX64 = re.compile(r"[a-f0-9]{64}\Z")
HEX40 = re.compile(r"[a-f0-9]{40}\Z")
PATH = re.compile(r"(?:pilotsuite/tests/(?:[A-Za-z0-9_.-]+[.]test[.]cjs|test_[A-Za-z0-9_]+[.]py)|scripts/[A-Za-z0-9_.-]+[.]cjs)\Z")
HINTS = frozenset(("archived-native","archived-paired-git","current-app","current-git-history",
                   "current-support-tooling","hold-workflow-context-split","mixed-comparator"))
# These are source custody roles, never installation/permission roles.
LAYOUT = {
    "current-app": ("current","none","none"),
    "current-support-tooling": ("current","none","none"),
    "current-git-history": ("current","none","current"),
    "archived-native": ("archive","archive","none"), # V3 materializes the full archived pair, not a sliced tree
    "archived-paired-comparator": ("archive","archive","none"),
    "archived-paired-git": ("archive","archive","archive"),
    "mixed-comparator": ("current","archive","none"),
}
HINT_CONTEXTS = {
    "current-app":{"current-app"},
    "current-support-tooling":{"current-support-tooling"},
    "current-git-history":{"current-git-history"},
    "archived-native":{"archived-native","archived-paired-comparator"},
    "archived-paired-git":{"archived-paired-git"},
    "mixed-comparator":{"current-app","current-support-tooling","archived-native","archived-paired-comparator","mixed-comparator"},
    "hold-workflow-context-split":{"current-support-tooling","archived-paired-comparator"},
}
TERMINALS = frozenset(("pass","fail","error","skip","expected-failure","unexpected-success","cancelled"))
# The four official whole-file Node assertions do not register node:test
# methods. Only these exact immutable source identities may use a command
# receipt; no generic file-wrapper admission or caller-provided command.
COMMANDS = {
    'afterrun-helper-grid':('scripts/test_afterrun_comparison_helper_grid.test.cjs','65d3a5fb889b250405352102a27fc02f71f37fd3b765c6b6493451fee9d14751'),
    'house-playback-badge':('scripts/test_house_playback_badge_identity.test.cjs','3edd133d97e72079cd07040dfa5bc9c3f3a32c289d212f3cca6b21e4234e1b9a'),
    'house-window-badge':('scripts/test_house_window_badge_identity.test.cjs','3615133cbfe7b50298c3120d3113ff513d51df158e0c0b2a1c70d57bada63e90'),
    'observation-groups':('pilotsuite/tests/recovered_native_observation_groups.test.cjs','24b34a5ff64136c2171d12c8f190985293424c2cb5c2e9fa4ed993a64a57263d'),
}
COMMAND_PATHS = {p:ident for ident,(p,_) in COMMANDS.items()}
# Exact public same-tree source, with private reviewed provenance retained.
PRIVATE_LABEL_SOURCE = {'appGeneration': 'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613', 'commit': '7b39c30baed65959b4c059eef636c1b546fa4d8b', 'tree': '673a34d0a9351b8f90a52f56e8ae9fa3920e76f1'}
PRIOR_LABEL_PUBLIC_SOURCE = {'appGeneration': 'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613', 'commit': '39283b1c91ac43efecc995bc742719db787be5aa', 'tree': '673a34d0a9351b8f90a52f56e8ae9fa3920e76f1'}
PRIOR_LABEL_PUBLIC_EQUIVALENCE_SOURCE_MAP_SHA = '2808b3f2064c0e2182e0259470c1e0e374c7c19dfe077633da59e47a4b9783ee'
CURRENT_PRIVATE_SOURCE = {'appGeneration': 'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613', 'commit': 'c025bb4ca3d4a4b9ca90ebf077c1360739a0dcd1', 'tree': 'eadf720faf351b6594a42de4e2d2b5627d12aa05'}
CURRENT_PUBLIC_EQUIVALENT = 'f37fa064569d70f5aecbf8b350542f663140503d'
PUBLIC_EQUIVALENCE_SOURCE_MAP_SHA = '39652da5617dd00791ec4b7b74629e8fb82b1e478d827d2366544f9e8afd189a'
CUMULATIVE_FIXTURE_PROJECTION_MAP_SHA = 'aa9f80187d3f5e50dd3e9f71232ef92343d8b63457df5218ffe5adec42135ca1'
CUMULATIVE_FIXTURE_PROJECTION_PATCH_SHA = '9c309cefbc02d08dd27633120da6636eb9b13dc8115417c0b964b7a58aab50d8'
PRIOR_CURRENT_ROWS_SHA = '740ece62409d62d87821f34eefce8d0a3757eb28e4aef184637a02061f45cc0c'
CURRENT_ROWS_SHA = '55e7de8011ae0642cae5b8039dcf0bd70fc0bfc79c73a391442099fe828f6cd2'
TRANSITION_CURRENT = {'appGeneration': 'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613', 'commit': 'f37fa064569d70f5aecbf8b350542f663140503d', 'tree': 'eadf720faf351b6594a42de4e2d2b5627d12aa05'}
PRIOR_HUE_TELEMETRY_CANDIDATE = {'appGeneration': 'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613', 'commit': 'c9ae81ddedb71d7cff0eeefe07ec40a3de96bc71', 'tree': 'b08008fab5685bdf7920d2380eb58986abbc5f9f'}
LABEL_BRANCH_REBIND_SOURCE_MAP_SHA = 'c6d32da62c25ea248df571fd488f4bbc79b5d0a0bb9560ab1e4e426775f47c1f'
LABEL_BRANCH_REBIND_PATCH_SHA = '974647bcf19acea7d2c263920c64d42d7e53b121aa210809a53e641f0b08ddc4'
PRIOR_LABEL_STANDALONE_HUE_TELEMETRY_SOURCE_SHA = '3ccc3f79e1fed1f11d9e7839502cc0f777863906d97566ef3eefd403d5b98552'
CURRENT_STANDALONE_HUE_TELEMETRY_SOURCE_SHA = 'cb8dad8f288b93b9c489e747507e9afb74d018f318e5120309025300642c16f6'
PRIOR_MOBILE_CANDIDATE = {'appGeneration': 'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613', 'commit': '7fae58ffc9988934107a768dae4639959236b2f9', 'tree': 'b195eafef3b9eb15d8eddf55c85fd2604358cb57'}
HUE_TELEMETRY_REBIND_SOURCE_MAP_SHA = 'ca81cda03a11b6473c6063ddf61c55afe1bf3c6305b30c27ba4fe45784c2814b'
HUE_TELEMETRY_REBIND_PATCH_SHA = 'e208d087474613a2b408758dc27f2cb075bf70f904f86eb961b93431d21cc19a'
STANDALONE_HUE_TELEMETRY_SOURCE_SHA = '9bd0a8cf674f204eb7dc15b933bb576865f0c3cd0de745d51e457a9400edbb27'
PRIOR_HUE_CANDIDATE = {'appGeneration': 'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613', 'commit': 'c043dfa26c5d406ccb648a0f212ee654de96eb01', 'tree': '8cfd3bd1d9570d0d5385610e42196b38ac9e8cb1'}
MOBILE_REBIND_SOURCE_MAP_SHA = '219278637cde7bb7c2179dcfc1160ca4307b4ed2799ab1f19664d797021cb034'
MOBILE_REBIND_PATCH_SHA = '472910238078cdb1090c4c755001d7c54584f90f4d2887efd5ddbe1eae7a3214'
MOBILE_PROJECTION_NOTE_SHA = 'df5603959d442665fe9f41bea32a769f994a2c30ff28ba9e32607d2752d2be97'
PRIOR_TEMPERATURE_CANDIDATE = {'appGeneration': 'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613', 'commit': '6523fac82c07b7bcad3cc6ba1edb55993b649ca6', 'tree': '2cdcb70afb696f127a36b290e7c593a2ec6b1264'}
HUE_APPEND_SOURCE_MAP_SHA = '2d7b038eb11e8835153acc79a8fd6756cec75088dc340e89816ba4af576431d8'
HUE_APPEND_PATCH_SHA = '532d2a91a26afa24f5fd101b4668c51d558c3f447ee78dea803b34008905ce23'
HUE_APPENDED_SUPPORT = {'scripts/test_app_direct_hue_aftercheck_fixture_helpers.test.cjs': 'c760160d0762f257cced8c197f11375a58c589a7d2739618c18aecb188fd2530', 'scripts/test_app_direct_hue_composed_source.test.cjs': '0fe331dbf9d37b97498836f611b5b5b3a406e25b9ccb0a5560a476caed13f3ec'}
PRIOR_HOUSE_SUPPORT_CANDIDATE = {'appGeneration': 'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613', 'commit': '015ce8306176bef96b540dd70b4bd081499408fd', 'tree': '58847bcd171249b8af066155169fa623d5328855'}
TEMPERATURE_REBIND_SOURCE_MAP_SHA = 'f76a8b93839c8994a2c1b7af1f49ef87a627f605fe54c5e94833357e16f3b566'
TEMPERATURE_REBIND_PATCH_SHA = 'f3e72919b87521600a8137c3687ca3c36cd7816de818468be4bc3d93c6b5099e'
TEMPERATURE_CHANGED = 'scripts/test_current_temperature_module.test.cjs'
TEMPERATURE_DEPENDENCIES = {'archive': {'pilotsuite/pilotsuite/web/legacy-zone-history.js': 'a8cbb924e765d53f21e6bc9efdfabe152f138db387c4b1f83212140f80aacb8e', 'scripts/test_app_direct_stock_cockpit_browser.cjs': '76376a7af410837ce251178b3d0f08e9a1bb9b87de213528f7262778cab96296'}, 'candidate': {'pilotsuite/pilotsuite/web/legacy-zone-history.js': 'a8cbb924e765d53f21e6bc9efdfabe152f138db387c4b1f83212140f80aacb8e', 'scripts/test_app_direct_stock_cockpit_browser.cjs': '1f98c86a769aeca690eebbc559945e0988721f7527d633cfce88b01dc43f88fb'}, 'legacy': {'pilotsuite/pilotsuite/web/legacy-zone-history.js': 'a8cbb924e765d53f21e6bc9efdfabe152f138db387c4b1f83212140f80aacb8e', 'scripts/test_app_direct_stock_cockpit_browser.cjs': '33fa9aaee3cb0509b91f64b02ed277853d12cc7b18146db3f39cc3d11b85dceb'}}
PRIOR_APPEND_CANDIDATE = {'appGeneration': 'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613', 'commit': '34931a24ae0c10faa4e54cc353e80c550ed86137', 'tree': '6bfe49ae4bcd57a23edfc5669c99e4696b36e774'}
PRIOR_APPEND_PUBLIC_EQUIVALENT = 'db3317787e558a5a85d8ff75099ca20251193ca2'
SUPPORT_REBIND_SOURCE_MAP_SHA = 'fe3f14e001f960ae5784e2ee9892f39bb59d24552ccdbf89942adc934bd22ac4'
SUPPORT_REBIND_PATCH_SHA = 'a5c3faf7f1e10bfae096df182545f2bd50926db9c82c09ee64de0e435268d816'
PRIOR_REVIEWED_PRODUCT = {'appGeneration': 'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613', 'commit': '212946e8d554940d1aa817aae5ae1d4cebbcdb20', 'tree': 'eaef36818d9dc6f3d732a7e02d7cf507393be303'}
APPEND_SOURCE_MAP_SHA = 'f9cf0645fcc8471640425b278b3cbb908589a956db412046f69263dd70d61cd6'
TRANSITION_LEGACY = {'appGeneration': '28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41', 'commit': 'be262b13f9fc81842eca0d134346d0268fea4979', 'tree': 'f947e1ea6c1f03a8d85d0e6d52eb4dc187ffd1ce'}
TRANSITION_ARCHIVE = {'appGeneration': '28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41', 'commit': '6afcf3a2e47b0e628ff87d8761f41c8edcd399b3', 'tree': 'f72bd8ad9b3d85697ab723425037af64d375ba1a'}
OLD_FROZEN_CANDIDATE = {'appGeneration': '28c9c1c6dce78c5545a7631adbffe92db9a9c97614c100172cdafc0bce42fb41', 'commit': 'cbf9fbfe13305318370c007adb1ab2f0bf7bc7b3', 'tree': 'de0d8f524671a94933a0a35bd9ad270f141f85e7'}
CHANGED_ENTRIES = {
    'scripts/test_current_temperature_module.test.cjs':('temperature', 'c0c3e681eac215c963e2afc84840bfc0b60b5cd2cc64833eb1ecbe654a7efd74', 'c38ca7d079ae7cf763b41218d7c81b0815b53a8c0a1aea283f900ab84bd1310d', 'dff49c68d539d6f10952afdbd56983691b2647b20eeda1a7af97fa27f8dbb98c'),
    'pilotsuite/tests/native-habitus-layout.test.cjs':('layout','973aecd0629b3fd6be80f1cbd173b63d44a288f6cdddd449f62337f90e6f1062','9111a1ed403df60710831632768b9fd428d1e688393431884781ee6431d942a7','973aecd0629b3fd6be80f1cbd173b63d44a288f6cdddd449f62337f90e6f1062'),
    'pilotsuite/tests/native_styx_contextual_temperature_draft.test.cjs':('styx','a9915846316c5d9b7c4e9bdffaf46397817140f084c53232cf99b12a0fc04abb','890984b9835af45cb565fd4ed9fe0f51be65f1fdb38e2f9f9c6fabcbadc0c97d','a9915846316c5d9b7c4e9bdffaf46397817140f084c53232cf99b12a0fc04abb'),
    'pilotsuite/tests/stock_habitus_inventory.test.cjs':('stock','d1b6a46c6f36f538d4fc1c06fe6f872ae4d51190bb4aa9005c0b9f24e5bd03e7','f7101ba726da3bcc443412203e57d1eeaa5ac7635121a4fc264568275e8e7c8a','d1b6a46c6f36f538d4fc1c06fe6f872ae4d51190bb4aa9005c0b9f24e5bd03e7'),
    'scripts/test_app_borrowed_host_actual.cjs':('borrowed','da555be782a03619427cdd2d49461c0ad34381a67c9d66a6010b3e934c5621df','146711ee10b6664186ca0d7ccc60d2d0847c7565ba93773aa239d23f6245231d','da555be782a03619427cdd2d49461c0ad34381a67c9d66a6010b3e934c5621df'),
}
APPENDED_SUPPORT = {
    **HUE_APPENDED_SUPPORT,
    'scripts/test_app_direct_house_order_fixture_source.test.cjs':'d6d29263a8a6ecc7600a0c53d21292b21890ce9a65ee78b12bd1e8fe4436684f',
    'scripts/test_app_direct_styx_fixture_source.test.cjs':'3ae89ad47d31b1b40c9a28326e2576e23d178aa2a3e796314c9e18779bfa8f74',
    'scripts/test_current_product_fixture_pins.test.cjs':'b8a17d5b5532486e100d767bb583a93cad66146e645862f639e91e35cfb4f0d1',
    'scripts/test_app_direct_afterrun_fixture_helpers.test.cjs':'594940d05e480fad50804a3e97ec7e8a3f0a4956a1d478d4d5e657097a8ab134',
}
APPROVED_APPEND_PATHS = set(APPENDED_SUPPORT)
STYX_CHANGED = "pilotsuite/tests/native_styx_contextual_temperature_draft.test.cjs"
BORROW_CHANGED = "scripts/test_app_borrowed_host_actual.cjs"
STYX_OLD_FOUR_WAY = "one canonical Styx local mount is byte-identical across the two classic entrypoints and both module assets"
BORROW_MIXED_RECORDER = "borrowed compressed Recorder projection keeps exact numeric zero, gaps and binary type only"
BORROW_NEW_NAMES = frozenset(('direct zone device ordering primary singleton/group before passive devices, stable custody false', 'direct zone device ordering primary singleton/group before passive devices, stable custody true', 'direct scene result aftercheck is one explicit stock per-leaf read after ACK, no causal or attribute claim', 'direct scene result aftercheck reports a real mismatch and unknown separately without calling a service', 'direct scene result aftercheck refuses malformed ACK or unsupported saved binary comparison without reads', 'direct scene result aftercheck rejects target identity loss, foreign state and held role loss without replay', 'direct scene result aftercheck erases displaced evidence and denies observed button ABA', 'direct scene result aftercheck refuses stale stock role after exact read and malformed current state evidence', 'direct selected Styx humidity reuses same physical owner and typed publication, with trusted visible preset and no HA/provider wire', 'direct selected Brain trace pending lifecycle restore-before-reply keeps the exact owner and does not leave a stale pending report', 'direct selected Brain trace pending lifecycle restore-after-reply keeps the exact owner and does not leave a stale pending report', 'direct selected Brain trace pending lifecycle route-replaced keeps the exact owner and does not leave a stale pending report', 'direct selected Brain trace pending lifecycle actor-lost keeps the exact owner and does not leave a stale pending report'))

ZONE_DEPENDENCIES = {
    "custom_components/pilotsuite_single_action/zone.js":"885f905d286a3ab3ee3090513e40b303d65fe9a5896a91018a05d393a6698383",
    "pilotsuite/pilotsuite/web/app-panel/zone-v27.js":"a0a41860b704a4d4c0023cbd447686b1a3fafdd89f738d7060b8609a9e01f493",
}
NEW_ZONE_DEPENDENCIES = {**ZONE_DEPENDENCIES,
    "pilotsuite/pilotsuite/web/app-panel/zone-v27.js":"92d6af224abff0886b33446fabe72aaed6c88c59e9c4abc2f8973d8c2434884f",
}
AFTER_RUN_DEPENDENCIES = {
    "custom_components/pilotsuite_single_action/afterrun_review_view.js":"87aff6fb454f46b59f26c2c0d646add29b95b70cfea506964741cb8ce46ebc26",
    "pilotsuite/pilotsuite/web/app-panel/afterrun-review-v1.js":"87aff6fb454f46b59f26c2c0d646add29b95b70cfea506964741cb8ce46ebc26",
}
COMMAND_SIGNALS = frozenset(("SIGHUP","SIGABRT","SIGBUS","SIGFPE","SIGILL","SIGINT","SIGKILL","SIGPIPE","SIGQUIT","SIGSEGV","SIGTERM","SIGXCPU","SIGXFSZ"))

CURRENT_ANATOMY = frozenset(("test_app_owned_panel_asset_identity","test_app_owned_web_asset_identity_metadata",
    "test_app_owned_web_asset_identity_complete_inventory","test_app_loaded_generation_is_independent_and_self_normalizes_only_own_fields"))
CURRENT_PUBLISHER = frozenset(("test_disabled_default_no_key_no_route_no_announcement","test_first_explicit_identity_and_no_overwrite",
    "test_exact_discovery_keeps_public_identity_across_versions","test_packaged_layout_rejects_unknown_or_hidden_cards"))

class InvalidReceipt(ValueError):
    """Fixed integrity failure, not a path, test name or raw exception."""

def require(condition):
    if not condition:
        raise InvalidReceipt("HOLD_RECEIPT_INTEGRITY")

def keys(value, expected):
    require(type(value) is dict and value.keys() == set(expected))

def sha(data):
    return hashlib.sha256(data).hexdigest()

def canonical(value):
    return json.dumps(value,ensure_ascii=True,sort_keys=True,separators=(",",":"),allow_nan=False).encode("ascii")

def digest(value):
    return sha(canonical(value))

def hex64(value):
    require(type(value) is str and HEX64.fullmatch(value) is not None)
    return value

def hex40(value):
    require(type(value) is str and HEX40.fullmatch(value) is not None)
    return value

def positive(value, maximum=1000000):
    require(type(value) is int and 1 <= value <= maximum)
    return value

def nonnegative(value, maximum=1000000):
    require(type(value) is int and 0 <= value <= maximum)
    return value

def bounded_text(value, maximum=512):
    require(type(value) is str and 0 < len(value) <= maximum and all(ord(c)>=32 and ord(c)!=127 for c in value))
    return value

def path_string(value):
    require(type(value) is str and PATH.fullmatch(value) is not None and
            ".." not in PurePosixPath(value).parts and value==PurePosixPath(value).as_posix())
    return value

def identity(value):
    keys(value,("commit","tree","appGeneration"))
    hex40(value["commit"]);hex40(value["tree"]);hex64(value["appGeneration"])

def toolchain(value):
    keys(value,("pythonVersion","nodeVersion","environmentSha256"))
    require(type(value["pythonVersion"]) is str and re.fullmatch(r"3[.]14[.]\d+",value["pythonVersion"]) is not None)
    require(type(value["nodeVersion"]) is str and re.fullmatch(r"v\d+[.]\d+[.]\d+",value["nodeVersion"]) is not None)
    hex64(value["environmentSha256"])

def validate_manifest(m):
    keys(m,("schema","status","legacy","candidate","archive","legacyRosterSHA256","candidateRosterSHA256","classificationInventorySHA256","rows","transitionPolicySHA256"))
    require(m["schema"]=="pilotsuite-normal-unit-entrypoints/3" and m["status"]=="SOURCE_ROSTER_ONLY_METHOD_ASSIGNMENT_AND_RUNTIME_UNQUALIFIED")
    for x in ("legacy","candidate","archive"):identity(m[x])
    hex64(m["classificationInventorySHA256"]);require(m["transitionPolicySHA256"]==TRANSITION_POLICY_SHA)
    require(type(m["rows"]) is list and 0<len(m["rows"])<=10000)
    paths={};legacy=[]
    for row in m["rows"]:
        keys(row,("path","kind","loaderHint","legacySha256","currentSha256","archiveSha256"))
        p=path_string(row["path"])
        expected_kind="node-command" if p in COMMAND_PATHS else "python-unittest" if p.endswith(".py") else "node-test"
        require(p not in paths and row["kind"]==expected_kind and row["loaderHint"] in HINTS)
        if expected_kind=="node-command":
            pin=COMMANDS[COMMAND_PATHS[p]][1]
            require(row["loaderHint"]=="mixed-comparator" and all(row[x]==pin for x in ("currentSha256","archiveSha256","legacySha256")))
        hex64(row["currentSha256"])
        if p in APPENDED_SUPPORT:
            require(row["kind"]=="node-test" and row["loaderHint"]=="current-support-tooling" and row["legacySha256"] is None and
                    row["archiveSha256"] is None and row["currentSha256"]==APPENDED_SUPPORT[p])
        if p in CHANGED_ENTRIES:
            _,old_pin,new_pin,archive_pin=CHANGED_ENTRIES[p]
            require(row["kind"]=="node-test" and (row["legacySha256"],row["currentSha256"],row["archiveSha256"])==(old_pin,new_pin,archive_pin))
        if row["legacySha256"] is not None:
            hex64(row["legacySha256"]);require(p in CHANGED_ENTRIES or row["legacySha256"]==row["currentSha256"]);legacy.append(p)
        if row["archiveSha256"] is not None:hex64(row["archiveSha256"])
        paths[p]=row
    transition_paths=set(paths)&CHANGED_ENTRIES.keys();support_paths=set(paths)&APPENDED_SUPPORT.keys()
    if transition_paths or support_paths:
        require(m["candidate"]==TRANSITION_CURRENT and m["legacy"]==TRANSITION_LEGACY and m["archive"]==TRANSITION_ARCHIVE and
                {p for p,x in paths.items() if x["legacySha256"] is None}<=APPROVED_APPEND_PATHS)
    if transition_paths:require(transition_paths==CHANGED_ENTRIES.keys())
    if support_paths:require(support_paths==APPENDED_SUPPORT.keys())
    if len(paths)==542:require(digest(m["rows"])==CURRENT_ROWS_SHA)
    require(list(paths)==sorted(paths) and legacy==sorted(legacy) and legacy)
    require(sha(("\n".join(legacy)+"\n").encode())==m["legacyRosterSHA256"] and sha(("\n".join(paths)+"\n").encode())==m["candidateRosterSHA256"])
    return paths

def case_key(case):
    return digest(case)

def validate_inventory(inv, m, paths, manifest_sha, side):
    keys(inv,("schema","role","source","manifestSha256","toolchain","contextInventorySha256","cases","changedSourceEvidence"))
    require(inv["schema"]=="pilotsuite-normal-unit-method-inventory/3" and inv["role"]==side+"-paired" and
            inv["source"]==m[side] and inv["manifestSha256"]==manifest_sha)
    toolchain(inv["toolchain"]);hex64(inv["contextInventorySha256"])
    expected_field="legacySha256" if side=="legacy" else "currentSha256"
    selected={p for p,r in paths.items() if r[expected_field] is not None and r["kind"]!="node-command"}
    require(type(inv["cases"]) is list and 0<len(inv["cases"])<=200000)
    indexed={};occurrences=Counter();owners=Counter()
    for c in inv["cases"]:
        keys(c,("entry","entrySha256","declared","declaredSha256","identity"))
        entry=path_string(c["entry"]);declared=path_string(c["declared"])
        require(entry in selected and declared in selected and paths[entry]["kind"]==paths[declared]["kind"])
        require(c["entrySha256"]==paths[entry][expected_field] and c["declaredSha256"]==paths[declared][expected_field])
        v=c["identity"]
        if paths[entry]["kind"]=="python-unittest":
            keys(v,("caseId","ordinal"));bounded_text(v["caseId"])
        else:
            keys(v,("names","line","column","ordinal"))
            require(type(v["names"]) is list and 0<len(v["names"])<=64)
            for name in v["names"]:bounded_text(name,2048)
            positive(v["line"],1000000);positive(v["column"],8192)
        ordinal=positive(v["ordinal"])
        base=digest({**c,"identity":{k:x for k,x in v.items() if k!="ordinal"}})
        occurrences[base]+=1
        require(ordinal==occurrences[base])
        key=case_key(c);require(key not in indexed);indexed[key]=c;owners[entry]+=1
    # Every exact input module/file must have actual cases. Do not silently
    # omit a module or pretend source regex counts are discovered case IDs.
    require(owners.keys()==selected)
    if side=="candidate" and set(paths)&APPENDED_SUPPORT.keys():
        # New source-only support registrations are constrained by their exact
        # reviewed literal declarations, but actual Node events are mandatory.
        for row in load_transition_policy()["currentSupportAdditions"]:
            sites=[{"line":x["sourceRegistrationLineHint"],"columnHint":x["columnHint"],"callee":"test","topNames":[x["literalName"]]} for x in row["staticLiteralSourceSites"]]
            check_changed_sites(indexed,row["path"],sites,exact_columns=True)
    return indexed

def required_contexts(case, hint):
    """Small independently mapped exceptions; all other hints are advisory
    upper bounds. The exact per-method plan still needs separate review."""
    p=case["entry"];v=case["identity"]
    name=v.get("caseId","")
    method=name.rsplit(".",1)[-1]
    if p in APPENDED_SUPPORT:return {"current-support-tooling"}
    if p in CHANGED_ENTRIES:
        if p==STYX_CHANGED:return {"mixed-comparator"}
        if p==BORROW_CHANGED:
            actual=v.get("names",[])
            if actual==[BORROW_MIXED_RECORDER]:return {"mixed-comparator"}
            if len(actual)==1 and actual[0] in BORROW_NEW_NAMES:return {"current-app"}
            # Older mixed fixture still requires separately reviewed method plan;
            # no archived source can satisfy changed current method bytes.
            return {"current-app","mixed-comparator"}
        return {"current-app"}
    if p=="scripts/test_brain_active_marker_layout_runtime.test.cjs" and v.get("names",[])[-1:]==[
        "portable authored mode uses only pinned installed CI WebKit and never a private executable or module override"]:
        return {"archived-paired-comparator"}
    if p in ("pilotsuite/tests/native_wiki_bundle.test.cjs","pilotsuite/tests/test_native_app_openapi_bundle.py"):
        return {"archived-paired-comparator"}
    if p=="pilotsuite/tests/test_maintenance.py":
        return {"archived-paired-comparator"} if method=="test_store_observation_code_is_byte_identical_for_native_and_app" else {"current-app"}
    if p=="pilotsuite/tests/test_brain_anatomical_assets.py" and method in CURRENT_ANATOMY:return {"current-app"}
    if p=="pilotsuite/tests/test_ci_exact_source.py" and method=="test_wrong_commit_even_same_tree_and_dirty_bytes_fail":return {"current-support-tooling"}
    if p=="pilotsuite/tests/test_native_hermes_direct.py" and ".AppMigrationGate." in name:return {"current-app"}
    if p=="pilotsuite/tests/test_stable_presentation_publisher.py" and method in CURRENT_PUBLISHER:return {"current-app"}
    if p=="pilotsuite/tests/test_release_preflight.py" and method in (
        "test_ci_push_same_version_cannot_use_stale_receipt","test_ci_push_exact_before_allows_docs_and_new_version_but_not_invalid_event"):
        return {"archived-paired-comparator"}
    return HINT_CONTEXTS[hint]

def context_origin(kind):
    return "archive" if kind.startswith("archived-") else "current"

def case_source_for_context(case, paths, kind):
    require(kind in required_contexts(case,paths[case["entry"]]["loaderHint"]))
    origin=context_origin(kind)
    field="archiveSha256" if origin=="archive" else "currentSha256"
    # Historical test source may be used for a protected occurrence only if
    # both the owner entry and declaration bytes are exactly the same.
    require(paths[case["entry"]][field]==case["entrySha256"] and paths[case["declared"]][field]==case["declaredSha256"])
    return origin

def key_list(values, known):
    require(type(values) is list and len(values)<=200000)
    for k in values:hex64(k);require(k in known)
    require(len(values)==len(set(values)))
    return set(values)

def command_catalog(paths):
    return {ident:COMMANDS[ident] for p in paths if (ident:=COMMAND_PATHS.get(p)) is not None}

def command_ids(values,known):
    require(type(values) is list and all(type(x) is str and x in known for x in values) and len(values)==len(set(values)))
    require(values==[x for x in known if x in values]);return set(values)

def command_argv(ident):
    require(type(ident) is str and ident in COMMANDS)
    return ["node","--test",COMMANDS[ident][0]]

def command_dependencies(ident,candidate_source):
    require(type(ident) is str and ident in COMMANDS and candidate_source in (TRANSITION_CURRENT,OLD_FROZEN_CANDIDATE))
    return dict(AFTER_RUN_DEPENDENCIES if ident=="afterrun-helper-grid" else NEW_ZONE_DEPENDENCIES if candidate_source==TRANSITION_CURRENT else ZONE_DEPENDENCIES)

def command_result(o,ident,raw_sha,candidate_source):
    keys(o,("commandId","entry","entrySha256","sourceOrigin","argv","dependencySha256","started","finished",
            "exitCode","signal","timedOut","cleanupConfirmed","rawLogSha256"))
    p,pin=COMMANDS[ident];require(o["commandId"]==ident and o["entry"]==p and o["entrySha256"]==pin and
        o["sourceOrigin"]=="current" and o["argv"]==command_argv(ident) and o["dependencySha256"]==command_dependencies(ident,candidate_source) and
        type(o["started"]) is int and o["started"]==1 and type(o["finished"]) is int and o["finished"]==1 and
        o["rawLogSha256"]==hex64(raw_sha) and type(o["timedOut"]) is bool and type(o["cleanupConfirmed"]) is bool)
    exit_code,signal=o["exitCode"],o["signal"]
    require((type(exit_code) is int and 0<=exit_code<=255 and signal is None) or
            (exit_code is None and type(signal) is str and signal in COMMAND_SIGNALS))
    return exit_code==0 and signal is None and not o["timedOut"] and o["cleanupConfirmed"]

def load_transition_policy():
    root=Path(__file__).resolve().parent;raw=safe_read(root,"transition-policy.json",LIMIT_JSON)
    require(sha(raw)==TRANSITION_POLICY_SHA)
    policy=decode(raw);require(policy["schema"]=="pilotsuite-changed-entry-source-policy/1" and
        policy["current"]==TRANSITION_CURRENT and policy["legacy"]==TRANSITION_LEGACY and policy["archive"]==TRANSITION_ARCHIVE)
    require({x["path"]:(x["id"],x["oldSHA256"],x["newSHA256"],x["archiveSHA256"]) for x in policy["paths"]}==CHANGED_ENTRIES)
    require(policy["priorReviewedProduct"]==PRIOR_REVIEWED_PRODUCT and policy["currentAppendOnlySourceMapSHA256"]==APPEND_SOURCE_MAP_SHA and
            policy["priorAppendOnlyCandidate"]==PRIOR_APPEND_CANDIDATE and policy["priorAppendOnlyPublicEquivalentSameTree"]==PRIOR_APPEND_PUBLIC_EQUIVALENT and
            policy.get("currentPrivateSource")==CURRENT_PRIVATE_SOURCE and policy.get("currentPublicEquivalentSameTree")==CURRENT_PUBLIC_EQUIVALENT and
            policy.get("priorLabelPrivateSource")==PRIVATE_LABEL_SOURCE and policy.get("priorLabelPublicSource")==PRIOR_LABEL_PUBLIC_SOURCE and
            policy.get("priorLabelPublicEquivalenceSourceMapSHA256")==PRIOR_LABEL_PUBLIC_EQUIVALENCE_SOURCE_MAP_SHA and
            all(policy["priorLabelPrivateSource"][key]==policy["priorLabelPublicSource"][key] for key in ("tree","appGeneration")) and
            policy.get("currentCumulativeFixtureProjectionMapSHA256")==CUMULATIVE_FIXTURE_PROJECTION_MAP_SHA and
            policy.get("currentCumulativeFixtureProjectionPatchSHA256")==CUMULATIVE_FIXTURE_PROJECTION_PATCH_SHA and
            policy.get("priorCurrentRowsCanonicalSHA256")==PRIOR_CURRENT_ROWS_SHA and policy.get("currentRowsCanonicalSHA256")==CURRENT_ROWS_SHA and
            policy.get("currentPublicEquivalenceSourceMapSHA256")==PUBLIC_EQUIVALENCE_SOURCE_MAP_SHA and
            policy["current"]["commit"]==CURRENT_PUBLIC_EQUIVALENT and
            all(policy["current"][key]==policy["currentPrivateSource"][key] for key in ("tree","appGeneration")) and
            policy["currentSupportRebindSourceMapSHA256"]==SUPPORT_REBIND_SOURCE_MAP_SHA and
            policy["currentSupportRebindPatchSHA256"]==SUPPORT_REBIND_PATCH_SHA and
            policy["priorHouseSupportCandidate"]==PRIOR_HOUSE_SUPPORT_CANDIDATE and policy["currentTemperatureRebindSourceMapSHA256"]==TEMPERATURE_REBIND_SOURCE_MAP_SHA and
            policy["currentTemperatureRebindPatchSHA256"]==TEMPERATURE_REBIND_PATCH_SHA and policy["temperatureSourceDependencies"]==TEMPERATURE_DEPENDENCIES and
            policy["priorTemperatureCandidate"]==PRIOR_TEMPERATURE_CANDIDATE and policy["currentHueAppendOnlySourceMapSHA256"]==HUE_APPEND_SOURCE_MAP_SHA and
            policy["currentHueAppendOnlyPatchSHA256"]==HUE_APPEND_PATCH_SHA and
            policy["priorHueCandidate"]==PRIOR_HUE_CANDIDATE and policy["currentMobileRebindSourceMapSHA256"]==MOBILE_REBIND_SOURCE_MAP_SHA and
            policy["currentMobileRebindPatchSHA256"]==MOBILE_REBIND_PATCH_SHA and policy["mobileProjectionNoteSHA256"]==MOBILE_PROJECTION_NOTE_SHA and
            policy["priorMobileCandidate"]==PRIOR_MOBILE_CANDIDATE and
            policy["currentHueTelemetryRebindSourceMapSHA256"]==HUE_TELEMETRY_REBIND_SOURCE_MAP_SHA and
            policy["currentHueTelemetryRebindPatchSHA256"]==HUE_TELEMETRY_REBIND_PATCH_SHA and
            policy["priorHueTelemetryCandidate"]==PRIOR_HUE_TELEMETRY_CANDIDATE and
            policy["currentLabelBranchRebindSourceMapSHA256"]==LABEL_BRANCH_REBIND_SOURCE_MAP_SHA and
            policy["currentLabelBranchRebindPatchSHA256"]==LABEL_BRANCH_REBIND_PATCH_SHA and
            policy["priorStandaloneHueTelemetrySourceProposalSHA256"]==STANDALONE_HUE_TELEMETRY_SOURCE_SHA and
            policy.get("priorLabelStandaloneNodeSupportSourceProposalSHA256")==PRIOR_LABEL_STANDALONE_HUE_TELEMETRY_SOURCE_SHA and
            digest(policy.get("priorLabelStandaloneNodeSupportSourceProposal"))==PRIOR_LABEL_STANDALONE_HUE_TELEMETRY_SOURCE_SHA and
            digest(policy["standaloneNodeSupportSourceProposal"])==CURRENT_STANDALONE_HUE_TELEMETRY_SOURCE_SHA and
            {x["path"]:x["currentSha256"] for x in policy["currentSupportAdditions"]}==APPENDED_SUPPORT)
    return policy

def current_support_details(path):
    require(type(path) is str and path in APPENDED_SUPPORT)
    row=next(x for x in load_transition_policy()["currentSupportAdditions"] if x["path"]==path)
    return {"currentSupportSourcePins":dict(row["supportSourcePins"]),"requiredToolchains":list(row["requiredToolchains"])}

def temperature_support_details(side):
    require(type(side) is str and side in ("legacy","candidate"))
    return {"currentSupportSourcePins":dict(load_transition_policy()["temperatureSourceDependencies"][side]),"requiredToolchains":["node"]}

def method_terminal(o,case,key,origin):
    keys(o,("key","entrySha256","declaredSha256","sourceOrigin","started","finished","outcome","subtestFailures"))
    require(o["key"]==key and o["sourceOrigin"]==origin and o["entrySha256"]==case["entrySha256"] and o["declaredSha256"]==case["declaredSha256"])
    require(type(o["started"]) is int and o["started"]==1 and type(o["finished"]) is int and o["finished"]==1 and
            type(o["outcome"]) is str and o["outcome"] in TERMINALS)
    failures=nonnegative(o["subtestFailures"]);return o["outcome"]=="pass" and failures==0

def check_changed_sites(index,p,sites,*,exact_columns=False):
    # The reviewed source map constrains *actual* declaration source
    # coordinates/name paths, never manufactures a case or event ID.
    by_line={x["line"]:x for x in sites};require(len(by_line)==len(sites))
    seen={lin:[] for lin in by_line}
    for key,c in index.items():
        if c["entry"]!=p:continue
        require(c["declared"]==p);v=c["identity"];names=v["names"];site=by_line.get(v["line"]);require(site is not None)
        if exact_columns:require(v["column"]==site["columnHint"])
        if site["callee"]=="t.test":
            require(len(names)>=2 and names[0] in site["parentTopNames"] and
                    (site["literalName"] is None or names[-1]==site["literalName"]))
        else:require(site["callee"]=="test" and len(names)==1 and names[0] in site["topNames"])
        seen[v["line"]].append(names[-1])
    for line,site in by_line.items():
        # A dynamically nested call site must have actual observations; its
        # count/names are NOT inferred from source. Any missing site HOLDs.
        require(bool(seen[line]))
        if site["callee"]=="test":require(Counter(seen[line])==Counter(site["topNames"]))
    return by_line

# Shared exact canonical normalized producer evidence. The existing actual
# producer owns runtime lifecycle validation; both scoped reuse and changed
# baseline custody now cross-check its terminal rows, not their hash alone.
NODE_LEDGER_EVENTS=frozenset(("test:enqueue","test:dequeue","test:start","test:complete","test:pass","test:fail","test:stdout","test:stderr",
    "test:diagnostic","test:plan","test:summary","actual-case-terminal","suite-terminal"))
NODE_COUNTS=frozenset(("tests","failed","passed","cancelled","skipped","todo","topLevel","suites"))

def ledger_rows(raw):
    require(type(raw) is bytes and 0<len(raw)<=LIMIT_LOG and raw.endswith(b"\n"))
    lines=raw.split(b"\n");require(lines[-1]==b"" and 1<len(lines)<=200001)
    for line in lines[:-1]:
        require(0<len(line)<=32768);row=decode(line)
        require(type(row) is dict and canonical(row)==line and type(row.get("event")) is str);yield row

def terminal_triples(outcomes):
    require(type(outcomes) is list and outcomes and len(outcomes)<=200000)
    expected=[]
    for o in outcomes:
        key=hex64(o["key"]);status=o["outcome"];require(type(status) is str and status in TERMINALS);failures=nonnegative(o["subtestFailures"])
        expected.append((key,status,failures))
    require(len({x[0] for x in expected})==len(expected));return expected

def validate_node_terminal_evidence(raw,outcomes,expected_counts=None):
    """Shared Node normalized terminal cross-check; counts originate from raw.

    Reuse already has the direct producer counts and checks them too. The
    baseline inventory has actual normalized outcomes and raw event logs;
    it derives counts only from the two actual identical runner summaries,
    never from a static call-site count or fabricated producer result.
    """
    expected=terminal_triples(outcomes);statuses=[o[1] for o in expected];require(all(x[2]==0 and x[1]!="error" for x in expected))
    if expected_counts is not None:
        keys(expected_counts,NODE_COUNTS)
        for val in expected_counts.values():nonnegative(val)
    seen=[];ids=set();summaries=set();terminal_phase=False;counts=None
    for row in ledger_rows(raw):
        event=row["event"];require(event in NODE_LEDGER_EVENTS)
        if event=="test:summary":
            keys(row,("event","counts","scope","success"));scope=row["scope"];actual=row["counts"]
            require(not terminal_phase and scope in ("entry","wrapper") and scope not in summaries)
            keys(actual,NODE_COUNTS)
            for val in actual.values():nonnegative(val)
            if counts is None:counts=actual
            else:require(counts==actual)
            require((expected_counts is None or counts==expected_counts) and type(row["success"]) is bool and row["success"]==(counts["failed"]==counts["cancelled"]==0));summaries.add(scope)
        elif event in ("actual-case-terminal","suite-terminal"):
            require(summaries=={"entry","wrapper"});terminal_phase=True
            keys(row,("event","id","key","outcome") if event=="actual-case-terminal" else ("event","id","outcome"))
            ident=positive(row["id"]);require(ident not in ids);ids.add(ident)
            if event=="suite-terminal":require(row["outcome"]=="pass")
            else:
                require(type(row["outcome"]) is str and row["outcome"] in TERMINALS);seen.append((hex64(row["key"]),row["outcome"],0))
        else:require(not terminal_phase)
    require(counts is not None and seen==expected and summaries=={"entry","wrapper"} and len(ids)==counts["tests"]+counts["suites"])
    require(counts["tests"]==len(expected) and counts["passed"]==statuses.count("pass") and counts["failed"]==statuses.count("fail") and
        counts["cancelled"]==statuses.count("cancelled") and counts["skipped"]==statuses.count("skip") and
        counts["todo"]==statuses.count("expected-failure")+statuses.count("unexpected-success"))
    return dict(counts)

def verify_changed_baseline_event_logs(legacy,candidate,seal,baseline_event_logs):
    """After exact verify_plan/verify_structure; same ten raw byte inputs.

    Bind ordered normalized outcome keys/statuses to actual terminal records
    from each exact old/current owner. Source identity, actual inventory and
    historical RED are independently checked in transition_baselines.
    """
    logs=seal["changedBaselineLogs"];require(type(logs) is dict and set(logs)=={"legacy","candidate"})
    expected={side+"-"+ident:h for side,items in logs.items() for ident,h in items.items()}
    require(type(baseline_event_logs) is dict and baseline_event_logs.keys()==expected.keys())
    known={row[0]:(p,*row[1:]) for p,row in CHANGED_ENTRIES.items()};seen=set();total=0;counts={}
    for side,inv in (("legacy",legacy),("candidate",candidate)):
        for e in inv["changedSourceEvidence"]:
            ident=e["id"];require(ident in known);p,old,new,archive=known[ident]
            label=side+"-"+ident;require(label in expected and label not in seen and e["entry"]==p and e["entrySha256"]==(old if side=="legacy" else new))
            raw=baseline_event_logs[label];require(type(raw) is bytes and 0<len(raw)<=LIMIT_LOG and sha(raw)==hex64(expected[label])==e["rawLogSha256"])
            total+=len(raw);require(total<=LIMIT_TOTAL_LOG);counts[label]=validate_node_terminal_evidence(raw,e["outcomes"]);seen.add(label)
    require(seen==expected.keys());return counts

def transition_baselines(inventories,indexes,policy_rows,seal):
    # Exact changed source entry outcomes and actual producer event-log
    # hashes from both paired baseline runs. Current four-way equality is a
    # known *diagnostic RED*, kept separate from historical/current passes.
    logs=seal["changedBaselineLogs"];require(type(logs) is dict and set(logs)=={"legacy","candidate"})
    baseline_red=0;historical_diagnostic_red=0
    for side in ("legacy","candidate"):
        x=inventories[side];idx=indexes[side];by_context=x["changedSourceEvidence"]
        require(type(by_context) is list and len(by_context)==len(policy_rows) and type(logs[side]) is dict and
                set(logs[side])=={r["id"] for r in policy_rows})
        for row,e in zip(policy_rows,by_context,strict=True):
            keys(e,("id","entry","entrySha256","rawLogSha256","outcomes"));p=row["path"]
            require(e["id"]==row["id"] and e["entry"]==p and e["entrySha256"]==row["oldSHA256" if side=="legacy" else "newSHA256"] and
                    e["rawLogSha256"]==hex64(logs[side][row["id"]]))
            wanted=[k for k,c in idx.items() if c["entry"]==p];out=e["outcomes"]
            require(type(out) is list and len(out)==len(wanted))
            for k,o in zip(wanted,out,strict=True):
                c=idx[k];good=method_terminal(o,c,k,"current")
                if side=="candidate" and p==STYX_CHANGED and c["identity"]["names"]==[STYX_OLD_FOUR_WAY]:
                    # No credit and no blanket expected failure: retain only
                    # this exact historical comparison's actual fail terminal.
                    require(not good and o["outcome"]=="fail" and o["subtestFailures"]==0);historical_diagnostic_red+=1
                elif not good:baseline_red+=1
    require(historical_diagnostic_red==(1 if policy_rows else 0))
    return baseline_red,historical_diagnostic_red

def validate_transition(m,paths,old,now,legacy,candidate,plan,seal):
    changed=set(paths)&CHANGED_ENTRIES.keys();old_entries={p for p,x in paths.items() if x["legacySha256"] is not None}
    # All unaltered owner occurrences retain exact keys, not just names.
    require({k for k,c in old.items() if c["entry"] not in changed}==
            {k for k,c in now.items() if c["entry"] in old_entries-changed})
    policy_rows=load_transition_policy()["paths"] if changed else []
    site_maps={};row_by={x["path"]:x for x in policy_rows}
    for p,row in row_by.items():
        osites=[x["old"] for x in row["mapped"]];nsites=[x["current"] for x in row["mapped"]]+row["addedSites"]
        check_changed_sites(old,p,osites,exact_columns=(p==TEMPERATURE_CHANGED));check_changed_sites(now,p,nsites,exact_columns=(p==TEMPERATURE_CHANGED))
        site_maps[p]={x["old"]["line"]:x["current"]["line"] for x in row["mapped"]}
    baseline_red,known_red=transition_baselines({"legacy":legacy,"candidate":candidate},{"legacy":old,"candidate":now},policy_rows,seal)
    wanted_old=[k for k,c in old.items() if c["entry"] in changed];pairs=plan["transitions"]
    require(type(pairs) is list and len(pairs)==len(wanted_old));mapped=set();historical={}
    for expected_old,x in zip(wanted_old,pairs,strict=True):
        keys(x,("oldKey","currentKey","disposition"));o=hex64(x["oldKey"]);n=hex64(x["currentKey"])
        require(o==expected_old and n in now and n not in mapped);mapped.add(n)
        a,b=old[o],now[n];p=a["entry"];av,bv=a["identity"],b["identity"];row=row_by[p]
        require(b["entry"]==p and av["names"]==bv["names"] and av["ordinal"]==bv["ordinal"] and av["column"]==bv["column"] and
                site_maps[p].get(av["line"])==bv["line"])
        historical_only=len(av["names"])==1 and av["names"][0] in row["historicalNames"]
        require(x["disposition"]==("archive-original" if historical_only else "current"))
        if historical_only:historical[n]=o
    novel=[k for k,c in now.items() if c["entry"] in changed and k not in mapped]
    require(plan["transitionAdditions"]==novel)
    for p,row in row_by.items():
        additions=[]
        for k in novel:
            c=now[k];v=c["identity"]
            if c["entry"]!=p:continue
            require(len(v["names"])==1 and v["ordinal"]==1);additions.append(v["names"][0])
        require(Counter(additions)==Counter(row["addedTopNames"]))
    require(len(historical)==sum(len(x["historicalNames"]) for x in policy_rows))
    # Styx exact archived original must execute *all* old actual methods,
    # including old App-side comparisons that do not credit current App.
    required_archive={k for k,c in old.items() if c["entry"]==STYX_CHANGED}|set(historical.values()) if changed else set()
    return historical,required_archive,baseline_red,known_red

def verify_plan(m, legacy, candidate, plan, seals):
    """Reuse exact existing source/assignment checks before any scoped run.

    This is still structural only; external qualified inventory/custody and
    actual subsequent process/receipt evidence are never authorized here.
    """
    paths=validate_manifest(m)
    manifest_sha=seals["manifestSha256"];hex64(manifest_sha)
    old=validate_inventory(legacy,m,paths,manifest_sha,"legacy")
    now=validate_inventory(candidate,m,paths,manifest_sha,"candidate")
    require(legacy["toolchain"]==candidate["toolchain"])
    commands=command_catalog(paths)
    keys(plan,("schema","manifestSha256","legacySha256","candidateSha256","transitionPolicySha256","contexts","holds","commandHolds","transitions","transitionAdditions"))
    require(plan["schema"]=="pilotsuite-normal-unit-method-plan/3" and seals["transitionPolicySha256"]==TRANSITION_POLICY_SHA and
            all(plan[k]==seals[k] for k in ("manifestSha256","legacySha256","candidateSha256","transitionPolicySha256")))
    historical,required_archive,baseline_red,known_red=validate_transition(m,paths,old,now,legacy,candidate,plan,seals)
    command_holds=command_ids(plan["commandHolds"],commands);command_assigned=set()
    holds=key_list(plan["holds"],now);assigned=set();contexts={};archive_assigned=set()
    require(not holds&historical.keys())
    styx_archive={k for k,c in old.items() if c["entry"]==STYX_CHANGED};styx_current={k for k,c in now.items() if c["entry"]==STYX_CHANGED and k not in historical}
    # The reviewed Styx bridge invokes the whole original archive fixture
    # and the full exact current selected group once, not split count unions.
    require(not holds&styx_current or styx_current<=holds)
    require(type(plan["contexts"]) is list and len(plan["contexts"])<=LIMIT_CONTEXTS)
    for c in plan["contexts"]:
        keys(c,("id","kind","inventorySha256","assigned","excluded","heldExcluded","historicalExcluded","archiveAssigned","archiveExcluded","commands"))
        kind=c["kind"];ident=c["id"];require(type(kind) is str and kind in LAYOUT and type(ident) is str and
           re.fullmatch(re.escape(kind)+r"-[0-9]{2,3}",ident) and ident not in contexts)
        hex64(c["inventorySha256"]);wanted=key_list(c["assigned"],now);excluded=key_list(c["excluded"],now);held_excluded=key_list(c["heldExcluded"],now)
        historical_excluded=key_list(c["historicalExcluded"],now)
        aw=key_list(c["archiveAssigned"],old);ax=key_list(c["archiveExcluded"],old)
        own_commands=command_ids(c["commands"],commands)
        require((wanted or own_commands or aw) and not wanted&assigned and not wanted&holds and not wanted&historical.keys() and
                not excluded&wanted and c["assigned"]==[k for k in now if k in wanted])
        require(aw<=required_archive and not aw&archive_assigned and (not aw or kind=="archived-paired-comparator") and
                c["archiveAssigned"]==[k for k in old if k in aw])
        require((not aw&styx_archive or styx_archive<=aw) and (not wanted&styx_current or styx_current<=wanted))
        for k in aw:
            ac=old[k];require(paths[ac["entry"]]["archiveSha256"]==ac["entrySha256"] and paths[ac["declared"]]["archiveSha256"]==ac["declaredSha256"])
        aowners={old[k]["entry"] for k in aw};require(ax=={k for k,x in old.items() if x["entry"] in aowners and k not in aw})
        archive_assigned|=aw
        # Mixed source is mandatory: archived-only cannot credit the current
        # App; current-only cannot execute the original native comparison.
        require(not own_commands or kind=="mixed-comparator")
        require(not own_commands&command_assigned and not own_commands&command_holds)
        command_assigned|=own_commands
        for k in wanted:case_source_for_context(now[k],paths,kind)
        owners={now[k]["entry"] for k in wanted}
        # Explicit Node selection skips are NOT outcomes/pass. They are only
        # permitted for independently assigned sibling occurrences in the
        # exact same entry file; receipt must repeat the exact exclusions.
        siblings={k for k,x in now.items() if x["entry"] in owners and paths[x["entry"]]["kind"]=="node-test" and k not in wanted}
        # Every nonselected Node sibling is accounted for. Explicit held
        # siblings remain a distinct HOLD, never separately assigned evidence.
        require(excluded==siblings-holds-historical.keys() and held_excluded==siblings&holds and historical_excluded==siblings&historical.keys())
        assigned|=wanted;contexts[ident]=c
    require(assigned|holds|historical.keys()==now.keys() and archive_assigned==required_archive)
    require(command_assigned|command_holds==commands.keys())
    return {"paths":paths,"old":old,"now":now,"contexts":contexts,"commands":commands,"commandAssigned":command_assigned,
            "commandHolds":command_holds,"holds":holds,"historical":historical,"requiredArchive":required_archive,
            "baselineRed":baseline_red,"knownHistoricalRed":known_red}

def verify_structure(m, legacy, candidate, plan, receipts, seals):
    """Pure check of exact externally sealed normalized receipts. No execution."""
    state=verify_plan(m,legacy,candidate,plan,seals)
    paths,old,now,contexts,commands,holds,historical,required_archive,command_holds,baseline_red,known_red=(state[k] for k in (
        "paths","old","now","contexts","commands","holds","historical","requiredArchive","commandHolds","baselineRed","knownHistoricalRed"))
    require(set(receipts)==contexts.keys() and set(seals["contexts"])==contexts.keys() and type(seals["commandLogs"]) is dict and
            set(seals["commandLogs"])==state["commandAssigned"])
    red=0;passed=0;command_red=0;command_pass=0;archive_red=0;archive_pass=0
    for ident,c in contexts.items():
        r=receipts[ident];s=seals["contexts"][ident]
        keys(r,("schema","contextId","kind","manifestSha256","legacySha256","candidateSha256","transitionPolicySha256","planSha256",
                 "candidateSource","archiveSource","toolchain","beforeInventorySha256","afterInventorySha256",
                 "layout","rawLogSha256","excluded","heldExcluded","historicalExcluded","archiveExcluded","unattributedEvents","outcomes","archiveOutcomes","commandOutcomes"))
        require(r["schema"]=="pilotsuite-normal-unit-context-receipt/3" and r["contextId"]==ident and r["kind"]==c["kind"])
        for k in ("manifestSha256","legacySha256","candidateSha256","transitionPolicySha256","planSha256"):require(r[k]==seals[k])
        require(r["candidateSource"]==m["candidate"] and r["archiveSource"]==m["archive"] and r["toolchain"]==candidate["toolchain"] and
                r["beforeInventorySha256"]==r["afterInventorySha256"]==c["inventorySha256"] and r["rawLogSha256"]==s["rawLogSha256"])
        layout=LAYOUT[c["kind"]];require(r["layout"]==dict(zip(("app","native","git"),layout)))
        require(all(r[k]==c[k] for k in ("excluded","heldExcluded","historicalExcluded","archiveExcluded")) and
                type(r["unattributedEvents"]) is int and r["unattributedEvents"]==0 and type(r["outcomes"]) is list)
        observed=set();wanted=set(c["assigned"])
        for o in r["outcomes"]:
            k=hex64(o["key"]);require(k in wanted and k not in observed);observed.add(k)
            expected=now[k];origin=case_source_for_context(expected,paths,c["kind"])
            if method_terminal(o,expected,k,origin):passed+=1
            else:red+=1
        require(observed==wanted and [o["key"] for o in r["outcomes"]]==c["assigned"])
        ao=r["archiveOutcomes"];require(type(ao) is list and len(ao)==len(c["archiveAssigned"]))
        for o,k in zip(ao,c["archiveAssigned"],strict=True):
            if method_terminal(o,old[k],k,"archive"):archive_pass+=1
            else:archive_red+=1
        co=r["commandOutcomes"];require(type(co) is list and len(co)==len(c["commands"]))
        for o,cmd in zip(co,c["commands"],strict=True):
            if command_result(o,cmd,seals["commandLogs"][cmd],m["candidate"]):command_pass+=1
            else:command_red+=1
    require(passed+red+len(holds)+len(historical)==len(now) and command_pass+command_red+len(command_holds)==len(commands) and
            archive_pass+archive_red==len(required_archive))
    return {"status":"RED_EXECUTION" if red or command_red or archive_red or baseline_red else "HOLD_UNCLASSIFIED_CASES" if holds or command_holds else "STRUCTURE_COMPLETE_NOT_NORMAL_GATE",
            "legacyCases":len(old),"candidateCases":len(now),"contexts":len(contexts),"passed":passed,"failed":red,"held":len(holds),
            "legacyCommands":sum(paths[p]["legacySha256"] is not None for p,_ in commands.values()),"candidateCommands":len(commands),
            "commandsPassed":command_pass,"commandsFailed":command_red,"commandsHeld":len(command_holds),
            "currentHistoricalMapped":len(historical),"archiveRequired":len(required_archive),"archivePassed":archive_pass,"archiveFailed":archive_red,
            "baselineFailed":baseline_red,"knownHistoricalDiagnosticRed":known_red,
            "normalGateAuthorized":False,"releaseAuthorized":False}

def strict_object(pairs):
    out={}
    for k,v in pairs:
        require(k not in out);out[k]=v
    return out

def decode(raw):
    def invalid(_):raise InvalidReceipt("HOLD_RECEIPT_INTEGRITY")
    return json.loads(raw.decode("utf-8","strict"),object_pairs_hook=strict_object,parse_constant=invalid)

def safe_read(root, relative, maximum):
    """Fixed-name, bounded regular file read; no symlink/traversal following."""
    root=Path(root);require(root.is_absolute() and root.resolve(strict=True)==root)
    path=PurePosixPath(relative);require(not path.is_absolute() and ".." not in path.parts)
    fd=os.open(root,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        for directory in path.parts[:-1]:
            child=os.open(directory,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=fd)
            os.close(fd);fd=child
        leaf=os.open(path.name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC,dir_fd=fd)
        with os.fdopen(leaf,"rb") as stream:
            info=os.fstat(stream.fileno());require(stat.S_ISREG(info.st_mode) and info.st_size<=maximum and info.st_nlink==1)
            raw=stream.read(maximum+1);require(len(raw)<=maximum and len(raw)==info.st_size)
            return raw
    finally:os.close(fd)

def verify_bundle(root, expected_seal_sha):
    """Caller must provide the independently trusted exact seal SHA. The
    seal binds each raw receipt/log; the runner/custody still needs qualification."""
    root=Path(root);require(root.is_absolute() and root.resolve(strict=True)==root);hex64(expected_seal_sha);raw=safe_read(root,"seal.json",LIMIT_JSON);require(sha(raw)==expected_seal_sha)
    seal=decode(raw);keys(seal,("schema","manifestSha256","legacySha256","candidateSha256","transitionPolicySha256","planSha256","contexts","commandLogs","changedBaselineLogs"))
    require(seal["schema"]==SEAL_SCHEMA and seal["manifestSha256"]==MANIFEST_SHA and seal["transitionPolicySha256"]==TRANSITION_POLICY_SHA)
    docs={}
    for name,file in (("manifest","entrypoints.json"),("legacy","legacy.json"),("candidate","candidate.json"),("plan","plan.json")):
        b=safe_read(root,file,LIMIT_JSON);require(sha(b)==hex64(seal[name+"Sha256"]));docs[name]=decode(b)
    m=docs["manifest"];require(len(m["rows"])==542 and sum(x["legacySha256"] is not None for x in m["rows"])==536 and
          m["legacyRosterSHA256"]==LEGACY_PATH_SHA and m["candidateRosterSHA256"]==CURRENT_PATH_SHA)
    require(type(seal["contexts"]) is dict and len(seal["contexts"])<=LIMIT_CONTEXTS)
    contexts={};ids=set();total_log=0
    for ident,s in seal["contexts"].items():
        require(type(ident) is str and re.fullmatch(r"[a-z-]+-[0-9]{2,3}",ident) and ident not in ids);ids.add(ident)
        keys(s,("receiptSha256","rawLogSha256"))
        rec=safe_read(root,"contexts/"+ident+".json",LIMIT_JSON);log=safe_read(root,"logs/"+ident+".log",LIMIT_LOG)
        total_log+=len(log);require(total_log<=LIMIT_TOTAL_LOG and sha(rec)==hex64(s["receiptSha256"]) and sha(log)==hex64(s["rawLogSha256"]) and len(log)>0)
        contexts[ident]=decode(rec)
    # The whole-file commands have their own bounded actual raw process logs
    # under exact allowlisted IDs, bound separately from the context log.
    command_logs=seal["commandLogs"];require(type(command_logs) is dict and set(command_logs)<=COMMANDS.keys())
    for ident,pin in command_logs.items():
        log=safe_read(root,"command-logs/"+ident+".log",LIMIT_LOG);total_log+=len(log)
        require(total_log<=LIMIT_TOTAL_LOG and len(log)>0 and sha(log)==hex64(pin))
    # Actual producer event logs for both changed-source baseline inventories
    # are individually sealed; a synthetic display-name map cannot substitute.
    bl=seal["changedBaselineLogs"];require(type(bl) is dict and set(bl)=={"legacy","candidate"});baseline_ids=set();baseline_logs={};known_ids={x[0] for x in CHANGED_ENTRIES.values()}
    for side,items in bl.items():
        require(type(items) is dict and set(items)==known_ids)
        for ident,pin in items.items():
            label=side+"-"+ident;baseline_ids.add(label);log=safe_read(root,"baseline-logs/"+label+".log",LIMIT_LOG);total_log+=len(log)
            require(total_log<=LIMIT_TOTAL_LOG and len(log)>0 and sha(log)==hex64(pin));baseline_logs[label]=log
    # Reject extra unpublished receipt/log files instead of choosing a subset.
    for directory,suffix,expected in (("contexts",".json",ids),("logs",".log",ids),("command-logs",".log",command_logs),("baseline-logs",".log",baseline_ids)):
        p=root/directory;require(p.is_dir() and not p.is_symlink() and {x.name for x in p.iterdir()}=={i+suffix for i in expected})
    result=verify_structure(m,docs["legacy"],docs["candidate"],docs["plan"],contexts,seal)
    verify_changed_baseline_event_logs(docs["legacy"],docs["candidate"],seal,baseline_logs)
    return result

def main():
    try:
        require(len(sys.argv)==3)
        result=verify_bundle(Path(sys.argv[1]),sys.argv[2])
    except (InvalidReceipt,ValueError,TypeError,KeyError,OSError,UnicodeError,RuntimeError,OverflowError):
        print('{"status":"HOLD_RECEIPT_INTEGRITY","normalGateAuthorized":false,"releaseAuthorized":false}')
        return 1
    print(json.dumps(result,sort_keys=True,separators=(",",":")))
    # Preview cannot satisfy a gate even if all actual structural receipts
    # were supplied. Integration with qualified producer/custody is separate.
    return 1

if __name__=="__main__":
    raise SystemExit(main())
