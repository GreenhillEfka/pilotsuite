"""PS-010: pinned synthetic acceptance matrix against the local product core."""

from copy import deepcopy
import json
from pathlib import Path
import sqlite3
import unittest

from pilotsuite.core.evidence_bundle import EvidenceInvalid, validate_reference
from pilotsuite.core.evidence_store import EvidenceStore


MATRIX_PATH = (Path(__file__).resolve().parents[2] / 'docs' / 'ps-010-fixtures'
               / 'evidencebundle-matrix.json')


class PS010EvidenceContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.matrix = json.loads(MATRIX_PATH.read_text(encoding='utf-8'))
        cls.cases = {case['id']: case for case in cls.matrix['cases']}
        if sorted(case['id'] for case in cls.matrix['cases']) != [
            'EB-01', 'EB-02', 'EB-03', 'EB-04', 'EB-05', 'EB-06',
        ]:
            raise ValueError('PS-010 requires exactly one row for each of EB-01 through EB-06')

    def setUp(self):
        self.assertIs(self.matrix['fixture_only'], True)
        self.assertIs(self.matrix['context']['external_connector_enabled'], False)
        self.scope = deepcopy(self.matrix['context']['request_scope'])
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.store = EvidenceStore(self.db)
        self.store.initialize()
        self.allowed = []

    def seed(self, ref):
        payload = self.matrix['fragments'][ref['locator']['passage_id']]['text'].encode('utf-8')
        self.store.append(ref, payload)
        self.allowed.append(deepcopy(ref))
        return payload

    def authorize(self, ref):
        # The current lab grant covers only explicitly admitted detail projections.
        return ref in self.allowed

    def test_EB_01_accepts_valid_bundle(self):
        case = self.cases['EB-01']
        self.assertEqual((case['operation'], case['expect']), ('validate', 'accept'))
        ref = deepcopy(self.matrix['bundles'][case['base']])
        payload = self.seed(ref)
        validate_reference(ref, request_scope=self.scope)
        self.assertEqual(self.store.read_bundle([ref], request_scopes=[self.scope],
                                                authorize=self.authorize), ((ref, payload),))

    def check_rejection(self, case_id, field, operation, reason):
        case = self.cases[case_id]
        self.assertEqual((case['operation'], case['expect'], case['reason']),
                         ('validate', 'reject', reason))
        base = self.matrix['bundles'][case['base']]
        payload = self.seed(base)
        self.assertEqual(self.store.read_bundle([base], request_scopes=[self.scope],
                                                authorize=self.authorize), ((base, payload),))
        item = deepcopy(base)
        mutation = case['mutation']
        self.assertEqual((mutation['path'], mutation['op']), ('/' + field, operation))
        if operation == 'remove':
            del item[field]
        else:
            item[field] = deepcopy(mutation['value'])
        missing = object()
        self.assertEqual({key for key in base.keys() | item.keys()
                          if base.get(key, missing) != item.get(key, missing)}, {field})
        with self.assertRaises(EvidenceInvalid) as rejected:
            validate_reference(item, request_scope=self.scope)
        self.assertEqual(str(rejected.exception), reason)

        # A rejected input must not reach the policy or SQLite, even if policy
        # would otherwise allow it. An empty store alone could mask a bad check.
        sql, policy_calls = [], []

        def allow_any(ref):
            policy_calls.append(ref)
            return True

        self.db.set_trace_callback(sql.append)
        try:
            self.assertIsNone(self.store.read_bundle([item], request_scopes=[self.scope],
                                                     authorize=allow_any))
        finally:
            self.db.set_trace_callback(None)
        self.assertEqual(policy_calls, [])
        self.assertEqual(sql, [])

    def test_EB_02_rejects_wrong_schema(self):
        self.check_rejection('EB-02', 'schema_version', 'replace', 'wrong_schema')

    def test_EB_03_rejects_foreign_scope(self):
        self.check_rejection('EB-03', 'scope', 'replace', 'foreign_scope')

    def test_EB_04_rejects_missing_hash(self):
        self.check_rejection('EB-04', 'hash', 'remove', 'missing_hash')

    def test_EB_05_rejects_invalid_locator(self):
        self.check_rejection('EB-05', 'locator', 'replace', 'invalid_locator')

    def test_EB_06_reads_exact_old_revision_with_newer_revision_present(self):
        case = self.cases['EB-06']
        self.assertEqual((case['operation'], case['expect']), ('read_revision', 'read'))
        old = deepcopy(self.matrix['bundles'][case['base']])
        new = deepcopy(self.matrix['bundles']['current'])
        self.assertEqual((old['revision'], new['revision']), (1, 2))
        self.assertEqual((old['schema_version'], new['schema_version']), (1, 1))
        self.assertEqual((old['source_id'], old['scope']), (new['source_id'], new['scope']))
        identity = {key: old[key] for key in ('source_id', 'revision', 'source_kind', 'locator')}
        identity['instance_id'] = old['provenance']['instance_id']
        self.assertEqual(identity, case['request'])
        old_bytes, new_bytes = self.seed(old), self.seed(new)
        self.assertNotEqual(old_bytes, new_bytes)
        self.assertNotEqual(old['hash'], new['hash'])
        read_options = {'request_scope': self.scope, 'authorize': self.authorize}
        self.assertEqual(self.store.read_revision(new, **read_options), (new, new_bytes))
        result = self.store.read_revision(old, **read_options)
        expected = dict(old, revision=case['expected_revision'], locator=case['expected_locator'])
        self.assertEqual(expected, old)
        self.assertEqual(result, (expected, old_bytes))
