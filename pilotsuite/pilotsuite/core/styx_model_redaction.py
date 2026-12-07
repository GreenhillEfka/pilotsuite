"""Private deny fingerprints for Styx model metadata, never provider credentials."""

import hmac
import re
import secrets
from dataclasses import dataclass, field

MAX_FINGERPRINTS = 256
MAX_MODEL_ID = 96
MIN_CREDENTIAL_LENGTH = 16


@dataclass(frozen=True)
class ModelRedaction:
    seed: bytes = field(default=b'', repr=False)
    entries: frozenset[tuple[int, str]] = field(default_factory=frozenset, repr=False)
    unavailable: bool = False

    @classmethod
    def parse(cls, payload):
        if (not isinstance(payload, dict) or set(payload) != {'seed', 'entries', 'version'}
                or type(payload['version']) is not int or payload['version'] != 1
                or not isinstance(seed := payload['seed'], str) or not re.fullmatch(r'[0-9a-f]{64}', seed)
                or not isinstance(rows := payload['entries'], list) or not 1 <= len(rows) <= MAX_FINGERPRINTS):
            raise ValueError('invalid model safety state')
        if not all(isinstance(row, list) and len(row) == 2
                   and type(row[0]) is int and MIN_CREDENTIAL_LENGTH <= row[0] <= MAX_MODEL_ID
                   and isinstance(row[1], str) and re.fullmatch(r'[0-9a-f]{64}', row[1]) for row in rows):
            raise ValueError('invalid model safety entry')
        entries = frozenset((length, digest) for length, digest in rows)
        if len(entries) != len(rows):
            raise ValueError('duplicate model safety entry')
        return cls(bytes.fromhex(seed), entries)

    def _fingerprint(self, value):
        return len(value), hmac.digest(self.seed, b'styx-model-safety-v1\0' + value, 'sha256').hex()

    def record(self, values):
        if self.unavailable:
            raise ValueError('model safety state unavailable')
        # Longer credentials cannot be contained in a valid model identifier.
        values = [value.encode('ascii') for value in values if MIN_CREDENTIAL_LENGTH <= len(value) <= MAX_MODEL_ID]
        if not values:
            return self
        current = self if self.seed else ModelRedaction(secrets.token_bytes(32))
        entries = current.entries | {current._fingerprint(value) for value in values}
        if len(entries) > MAX_FINGERPRINTS:
            raise ValueError('model safety capacity reached')
        return ModelRedaction(current.seed, frozenset(entries))

    def payload(self):
        return {'version': 1, 'seed': self.seed.hex(), 'entries': sorted(self.entries)}

    def blocks(self, model):
        if self.unavailable:
            return True
        if not self.entries:
            return False
        raw = model.encode('ascii')  # called only for validated bounded model IDs
        return any(self._fingerprint(raw[i:i + length]) in self.entries
                   for length in {length for length, _ in self.entries}
                   for i in range(len(raw) - length + 1))
