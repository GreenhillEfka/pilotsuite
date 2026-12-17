"""Preferences and bounded, tool-free transport for the product chat."""
import asyncio
import errno
import hmac
import json
import os
import re
import secrets
import stat
import tempfile
from dataclasses import dataclass, field, replace
from datetime import date
from pathlib import Path

from aiohttp import ClientConnectorError, ClientError, ClientSession, ClientTimeout, DummyCookieJar

from ..bundled_ollama import LOCAL_MODELS, OFFLINE_PRIMARY_MODELS, PREFERRED_OFFLINE_MODEL, PRODUCT_OLLAMA_URL
from .chat_archive import bounded
from .styx_model_redaction import MIN_CREDENTIAL_LENGTH, ModelRedaction

LOCAL_URL = PRODUCT_OLLAMA_URL
CLOUD_URL = 'https://ollama.com/api'
OPENAI_URL = 'https://api.openai.com/v1'
CONNECTIONS_FILE = Path('/run/secrets/pilotsuite-styx-connections.json')
PROVIDERS = ('ollama_local', 'openai', 'ollama_cloud')
RECOMMENDATIONS = [
    {'model':PREFERRED_OFFLINE_MODEL,'reason':'Bevorzugt für Offline-Assist; mitgeliefert, ca. 2,5 GB Modellgewichte, nicht RAM.'},
    {'model':'qwen3:0.6b','reason':'Textchat für kurze Fragen; ca. 523 MB Modellgewichte, nicht RAM.'},
    {'model':'qwen2.5:1.5b','reason':'Textchat für ausführlichere deutsche Fragen; ca. 986 MB Gewichte, nicht RAM.'},
    {'model':'qwen3:8b','reason':'Optionaler Vergleichskandidat für stärkere Hardware (ca. 5,2 GB Gewichte), nicht mitgeliefert.'},
]
ERRORS = {
    'invalid_request': (400, 'Ungültige Styx-Einstellung oder Textanfrage.'),
    'cloud_consent_required': (400, 'Cloud-Nutzung für diese Antwort ausdrücklich bestätigen.'),
    'provider_not_configured': (503, 'Dieser Anschluss ist für den Styx-Chat nicht eingerichtet.'),
    'provider_unavailable': (503, 'Der gewählte Anbieter ist gerade nicht verfügbar.'),
    'fallback_cloud_blocked': (503, 'Primäranbieter ausgefallen. Cloud-Fallback ohne Freigabe nicht verwendet.'),
    'fallback_failed': (503, 'Primäranbieter und konfigurierter Fallback haben keine Antwort geliefert.'),
    'auth_failed': (502, 'Der Anbieter verweigert den Zugriff. Kein Anbieterwechsel.'),
    'budget_or_rate': (429, 'Kontingent, Abrechnung oder Anfragelimit erreicht. Kein Anbieterwechsel.'),
    'busy': (429, 'Styx beantwortet bereits eine Frage.'),
    'settings_busy': (409, 'Während einer Antwort können die Styx-Einstellungen nicht gespeichert werden.'),
    'model_unavailable': (409, 'Gewähltes Modell nicht verfügbar oder nicht freigegeben.'),
    'invalid_response': (502, 'Keine bestätigte vollständige Textantwort. Kein Anbieterwechsel.'),
    'preferences_unavailable': (503, 'Styx-Einstellungen konnten nicht sicher geladen oder gespeichert werden.'),
    'preferences_changed': (409, 'Styx-Einstellungen wurden geändert. Bitte neu laden und erneut entscheiden.'),
    'assist_legacy_conflict': (409, 'Alte Assist-Modellwerte weichen von der gemeinsamen Auswahl ab.'),
    'assist_selection_required': (409, 'Für Assist-Text ein mitgeliefertes lokales Ollama-Primärmodell ohne Fallback speichern oder OpenAI mit einem zulässigen lokalen Fallback wählen.'),
    'credentials_unavailable': (503, 'Geschützter Schlüsselspeicher ist nicht verfügbar.'),
    'credentials_managed': (409, 'Dieser Anschluss wird außerhalb des Reiters verwaltet.'),
    'credentials_commit_uncertain': (503, 'Die Änderung ist im laufenden Speicher sichtbar, aber nach einem Neustart nicht bestätigt. Status neu laden, nicht automatisch wiederholen.'),
    'credentials_recovery_required': (503, 'Der Schlüsselstatus konnte nicht sicher bestätigt werden. Status neu laden, nicht automatisch wiederholen.'),
}


class ProviderError(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.code = code

    @property
    def status(self):
        return ERRORS[self.code][0]

    def public(self):
        return {'code':self.code, 'error':ERRORS[self.code][1]}


def unique_fields(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError('duplicate field')
        obj[key] = value
    return obj


def _file_stamp(info):
    return (info.st_dev, info.st_ino, info.st_ctime_ns, info.st_mtime_ns)


def _read(path, limit, *, with_stamp=False, dir_fd=None):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dir_fd)
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(stream.fileno())
        if (not stat.S_ISREG(info.st_mode) or stat.S_IMODE(info.st_mode) != 0o600
                or info.st_uid != os.geteuid() or info.st_nlink != 1):
            raise ValueError('invalid permissions')
        data = stream.read(limit + 1)
        if with_stamp and _file_stamp(os.fstat(stream.fileno())) != _file_stamp(info):
            raise ValueError('file changed while reading')
    if len(data) > limit:
        raise ValueError('over limit')
    result = json.loads(data, object_pairs_hook=unique_fields)
    if with_stamp:
        return result, _file_stamp(info)
    return result


def _model(value):
    return isinstance(value, str) and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}', value) is not None


def _assist_public_version(model):
    # Only the Assist OpenAI grant may describe a dated public model name.
    # A generic long owner string, key-shaped prefix or opaque segment is not metadata.
    match = re.fullmatch(r'([a-z][a-z0-9]{0,11}(?:-[a-z0-9][a-z0-9.]{0,11}){1,4})'
                         r'-(20[0-9]{2}-[0-9]{2}-[0-9]{2})', model)
    if not match or {'sk', 'sess', 'bearer', 'token', 'secret', 'key', 'apikey'} & set(match[1].split('-')):
        return False
    try:
        date.fromisoformat(match[2])
    except ValueError:
        return False
    return True


def _remote_row(row):
    # Alias exclusions reused from the archived provider WIP.
    details = row.get('details')
    return (any(row.get(field) for field in ('remote_model','remote_host'))
            or (isinstance(details, dict) and any(details.get(field) for field in ('remote_model','remote_host')))
            or any(isinstance(row.get(k), str) and row[k].casefold().endswith((':cloud','-cloud'))
                   for k in ('name','model')))


def _default_local(models):
    return next((model for model in LOCAL_MODELS if model in models), None)


def _selection(value):
    return (value is None or isinstance(value, dict) and set(value) == {'provider','model'}
            and value['provider'] in PROVIDERS and _model(value['model']))


def _preferences(value):
    return (isinstance(value, dict) and set(value) == {'primary','fallback'}
            and all(_selection(v) for v in value.values())
            and (value['fallback'] is None or value['primary'] is not None and value['primary'] != value['fallback']))


@dataclass(frozen=True)
class Binding:
    records: dict = field(default_factory=dict, repr=False)
    stamp: tuple = ()
    sensitive: tuple = field(default=(), repr=False)
    model_redaction: ModelRedaction = field(default_factory=ModelRedaction, repr=False)
    owner_providers: frozenset[str] = field(default_factory=frozenset)
    public_assist_models: frozenset[str] = field(default_factory=frozenset, repr=False)

    def permits_model(self, model):
        return not any(key in model for key in self.sensitive) and not self.model_redaction.blocks(model)

    def permits_provider_model(self, provider, model):
        return (self.permits_model(model)
                and (provider not in self.owner_providers or len(model) < MIN_CREDENTIAL_LENGTH
                     or provider == 'openai' and model in self.public_assist_models))


class StyxSettings:
    CLOUD_FILE = 'ollama-cloud.json'
    MODEL_SAFETY_FILE = 'model-safety.json'
    MODEL_SAFETY_REQUIRED = 'styx-model-safety-required.json'

    def __init__(self, data_dir):
        self.path = data_dir / 'styx-chat-preferences.json'
        self.credential_dir = data_dir / 'styx-provider-secrets'
        self.lock = asyncio.Lock()
        self.turn_slot = asyncio.Lock()
        self._revision_key = secrets.token_bytes(32)
        self.assist_text_enabled = False
        self._legacy_assist_models = None
        self._assist_path = None
        self._machine_keys = frozenset()

    def configure_assist_boundary(self, machine_keys, path):
        self._machine_keys = frozenset(machine_keys)
        self._assist_path = path

    def _assist_owner(self):
        return Binding() if self._assist_path is None else self._owner_connections(self._assist_path)

    def configure_assist_text(self, options):
        self.assist_text_enabled = True
        keys = ('styx_litellm_openai_model', 'styx_litellm_ollama_model')
        if any(key in options for key in keys):
            values = tuple(options.get(key) for key in keys)
            # Keep only well-formed references in memory; never publish old values.
            self._legacy_assist_models = tuple(value if _model(value) else None for value in values)

    def assist_selection_status(self, prefs):
        if not self.assist_text_enabled:
            return 'off'
        primary, fallback = prefs['primary'], prefs['fallback']
        cloud_pair = ((primary['model'], fallback['model'])
                      if primary is not None and primary['provider'] == 'openai'
                      and fallback is not None and fallback['provider'] == 'ollama_local'
                      and fallback['model'] in LOCAL_MODELS else None)
        if self._legacy_assist_models is not None and not prefs.get('assist_legacy_resolved'):
            if cloud_pair != self._legacy_assist_models:
                return 'legacy_conflict'
        if (primary is not None and primary['provider'] == 'ollama_local'
                and primary['model'] in OFFLINE_PRIMARY_MODELS and fallback is None):
            return 'offline_selection'
        return 'configured_selection' if cloud_pair is not None else 'selection_required'

    def _revision(self, preferences, connections, assist):
        return hmac.digest(self._revision_key, json.dumps([preferences, connections.stamp, connections.records,
                           connections.sensitive, connections.model_redaction.payload(), sorted(connections.owner_providers),
                           assist.stamp, assist.records.get('openai', ('', ()))[1]],
                           sort_keys=True).encode(),
                           'sha256').hex()

    def read(self):
        try:
            result = _read(self.path, 4096)
            if not isinstance(result, dict):
                raise ValueError()
            generation = result.pop('generation', None)
            resolved = result.pop('assist_legacy_resolved', False)
            if type(resolved) is not bool:
                raise ValueError()
            if (not _preferences(result) or not isinstance(generation, str)
                    or re.fullmatch(r'[0-9a-f]{32}', generation) is None):
                raise ValueError()
            return result | {'generation':generation} | ({'assist_legacy_resolved': True} if resolved else {})
        except FileNotFoundError:
            return {'primary':None, 'fallback':None, 'generation':None}
        except (OSError, ValueError, RecursionError):
            raise ProviderError('preferences_unavailable') from None

    def _owner_connections(self, path=None):
        path = CONNECTIONS_FILE if path is None else path
        # A transient owner overlay changes the parent namespace even after the
        # owner file disappears; do not make an older consent valid again.
        parent_stamp = ()
        for depth, parent_path in enumerate(path.parents):
            try:
                parent = parent_path.stat()
            except OSError:
                continue
            parent_stamp = (depth, *_file_stamp(parent))
            break
        try:
            entry = _file_stamp(path.lstat())
        except OSError:
            return Binding(stamp=parent_stamp)
        fingerprint = (parent_stamp, entry)
        try:
            data, stamp = _read(path, 8192, with_stamp=True)
            if stamp != entry or _file_stamp(path.lstat()) != stamp:
                return Binding(stamp=(fingerprint, 'changed'))
        except (OSError, ValueError, RecursionError):
            # Invalid permissions or contents never grant access, but their entry
            # metadata must still distinguish this state from an earlier one.
            return Binding(stamp=fingerprint)
        if not isinstance(data, dict) or set(data) - {'openai','ollama_cloud'}:
            return Binding(stamp=fingerprint)
        result = {}
        for name, row in data.items():
            if not isinstance(row, dict) or set(row) != {'key','models'}:
                continue
            key, models = row['key'], row['models']
            if (isinstance(key, str) and MIN_CREDENTIAL_LENGTH <= len(key) <= 512
                    and re.fullmatch(r'[A-Za-z0-9._-]+', key)
                    and isinstance(models, list) and 1 <= len(models) <= 24 and all(_model(m) for m in models)):
                result[name] = (key, tuple(dict.fromkeys(models)))
        keys = [key for key, _ in result.values()]
        if len(set(keys)) != len(keys):
            return Binding(stamp=fingerprint, sensitive=tuple(keys))
        return Binding({name:(key, tuple(m for m in models if not any(k in m for k in keys)))
                        for name,(key,models) in result.items()}, fingerprint, tuple(keys))

    def _cloud_dir(self, create=False):
        if create:
            self.credential_dir.mkdir(mode=0o700, exist_ok=True)
        directory = os.open(self.credential_dir, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        info = os.fstat(directory)
        if info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) != 0o700:
            os.close(directory)
            raise ValueError('invalid directory permissions')
        return directory

    @staticmethod
    def _cloud_payload(value, reserved):
        if not isinstance(value, dict) or set(value) != {'key','models'}:
            raise ValueError()
        key, models = value['key'], value['models']
        if (not isinstance(key, str) or not MIN_CREDENTIAL_LENGTH <= len(key) <= 512
                or re.fullmatch(r'[A-Za-z0-9._~+/\-]+=*', key) is None
                or not isinstance(models, list) or not 1 <= len(models) <= 24
                or not all(_model(m) for m in models) or len(set(models)) != len(models)
                or key in reserved or any(secret in model for secret in (*reserved, key) for model in models)):
            raise ValueError()
        return key, tuple(models)

    def _saved_cloud(self, reserved):
        try:
            directory = self._cloud_dir()
            try:
                row, stamp = _read(self.CLOUD_FILE, 4096, with_stamp=True, dir_fd=directory)
            finally:
                os.close(directory)
            return self._cloud_payload(row, reserved), stamp
        except FileNotFoundError:
            return None, ()
        except (OSError, ValueError, RecursionError):
            raise ProviderError('credentials_unavailable') from None

    def _read_model_safety(self, directory):
        try:
            payload, stamp = _read(self.MODEL_SAFETY_FILE, 32768, with_stamp=True, dir_fd=directory)
        except FileNotFoundError:
            return self._missing_model_safety()
        return ModelRedaction.parse(payload), stamp

    def _missing_model_safety(self):
        # A non-secret sentinel survives an App backup even though the private
        # ledger does not. Missing protected state must not mean a clean slate.
        try:
            self.path.with_name(self.MODEL_SAFETY_REQUIRED).lstat()
        except FileNotFoundError:
            return ModelRedaction(), ()
        return ModelRedaction(unavailable=True), ()

    def _model_safety_snapshot(self):
        try:
            directory = self._cloud_dir()
            try:
                return self._read_model_safety(directory)
            finally:
                os.close(directory)
        except FileNotFoundError:
            try:
                return self._missing_model_safety()
            except OSError:
                return ModelRedaction(unavailable=True), ()
        except (OSError, ValueError, RecursionError):
            return ModelRedaction(unavailable=True), ()

    def _remember_models_to_withhold(self, directory, candidates):
        current, _ = self._read_model_safety(directory)
        updated = current.record(candidates)
        if updated != current:
            self._write_private_json(directory, self.MODEL_SAFETY_FILE, updated.payload())
            # Before publishing a new key or unlinking the old key, make its
            # non-reversible safety fingerprint durable on the same filesystem.
            os.fsync(directory)
            if self._read_model_safety(directory)[0] != updated:
                raise ValueError('model safety state not committed')
        if updated.entries:
            try:
                self.path.with_name(self.MODEL_SAFETY_REQUIRED).lstat()
            except FileNotFoundError:
                data = os.open(self.path.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
                try:
                    self._write_private_json(data, self.MODEL_SAFETY_REQUIRED, {'version':1})
                    os.fsync(data)
                finally:
                    os.close(data)

    def _model_safety_marker_present(self):
        try:
            self.path.with_name(self.MODEL_SAFETY_REQUIRED).lstat()
            return True
        except FileNotFoundError:
            return False

    def _restore_model_safety(self, directory, previous, had_marker):
        current, _ = self._read_model_safety(directory)
        if current != previous:
            if previous.entries:
                self._write_private_json(directory, self.MODEL_SAFETY_FILE, previous.payload())
            else:
                try:
                    os.unlink(self.MODEL_SAFETY_FILE, dir_fd=directory)
                except FileNotFoundError:
                    pass
            os.fsync(directory)
        if not had_marker and self._model_safety_marker_present():
            data = os.open(self.path.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            try:
                os.unlink(self.MODEL_SAFETY_REQUIRED, dir_fd=data)
                os.fsync(data)
            finally:
                os.close(data)
        if self._read_model_safety(directory)[0] != previous:
            raise ValueError('model safety was not restored')

    def _merge_connections(self, owner):
        records = dict(owner.records)
        sensitive = set(owner.sensitive)
        model_redaction, _ = self._model_safety_snapshot()
        hidden = False
        try:
            # Read a protected App key even while an owner grant has priority:
            # dormant credentials must still be excluded from public metadata.
            cloud, stamp = self._saved_cloud(())
        except ProviderError:
            cloud, stamp, hidden = None, (), True
        if cloud is not None:
            if cloud[0] not in sensitive and 'ollama_cloud' not in records:
                records['ollama_cloud'] = cloud
            sensitive.add(cloud[0])
        hidden = hidden or model_redaction.unavailable
        binding = Binding(stamp=(owner.stamp, stamp, hidden), sensitive=tuple(sorted(sensitive)),
                          model_redaction=model_redaction, owner_providers=frozenset(owner.records))
        # External owner bindings are restored independently of App history.
        # Never publish a free-form owner model identifier that could contain a
        # complete credential, even on a fresh install with no local history.
        # The same allowlist is used for inference, not just for rendering.
        visible = {name:(key, tuple(m for m in models if binding.permits_provider_model(name, m))
                         if not hidden else ()) for name,(key,models) in records.items()}
        return Binding(visible, binding.stamp, binding.sensitive, model_redaction, binding.owner_providers), hidden

    def _connections(self):
        return self._merge_connections(self._owner_connections())[0]

    def connections_view(self):
        owner = self._owner_connections()
        raw, hidden = self._merge_connections(owner)
        binding, _ = self._scope_connections(raw)
        collisions = raw.records.keys() - binding.records.keys()
        removable = False
        try:
            directory = self._cloud_dir()
            try:
                meta = os.stat(self.CLOUD_FILE, dir_fd=directory, follow_symlinks=False)
                removable = not stat.S_ISDIR(meta.st_mode)
            finally:
                os.close(directory)
        except (OSError, ValueError):
            pass
        cloud = binding.records.get('ollama_cloud')
        if 'ollama_cloud' in collisions:
            state = 'binding_conflict'
        elif 'ollama_cloud' in owner.records:
            state = 'owner_managed'
        elif hidden:
            state = 'storage_unavailable'
        else:
            state = 'saved' if cloud else 'not_configured'
        models = [model for model in cloud[1] if binding.permits_provider_model('ollama_cloud', model)] if cloud else []
        openai = ('binding_conflict' if 'openai' in collisions else
                  'owner_managed' if 'openai' in owner.records else 'not_configured')
        return {'ollama_cloud':{'status':state,'models':list(models),'removable':removable},
                'openai':{'status':openai}}

    def _write_private_json(self, directory, name, payload):
        temporary = '.pending-' + secrets.token_hex(16)
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW
        fd = os.open(temporary, flags, 0o600, dir_fd=directory)
        try:
            with os.fdopen(fd, 'w', encoding='utf-8') as stream:
                json.dump(payload, stream, sort_keys=True)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, name, src_dir_fd=directory, dst_dir_fd=directory)
        finally:
            try:
                os.unlink(temporary, dir_fd=directory)
            except FileNotFoundError:
                pass

    async def change_cloud(self, payload, delete=False):
        async with self.lock:
            if self.turn_slot.locked():
                raise ProviderError('settings_busy')
            owner = self._owner_connections()
            if not delete and 'ollama_cloud' in owner.records:
                raise ProviderError('credentials_managed')
            reserved = tuple(self._machine_keys | set(owner.sensitive) | set(self._assist_owner().sensitive))
            try:
                saved, saved_stamp = self._saved_cloud(())
            except ProviderError:
                if not delete:
                    raise
                # Valid App-written keys have been recorded before publication.
                # Do not parse a damaged file or follow its links for removal.
                saved, saved_stamp = None, ()
            outgoing = (saved[0],) if saved is not None else ()
            incoming = ()
            if not delete:
                try:
                    key, models = self._cloud_payload(payload, reserved)
                    incoming = (key,)
                    guard, _ = self._model_safety_snapshot()
                    if guard.unavailable:
                        raise ProviderError('credentials_unavailable')
                    prefs = self.read()
                    if (any(guard.blocks(model) for model in models)
                            or (saved is not None and any(saved[0] in model for model in models))
                            or any(key in row['model'] for row in (prefs['primary'],prefs['fallback']) if isinstance(row, dict))
                            or any(key in model for _,models in owner.records.values() for model in models)):
                        raise ValueError()
                except ValueError:
                    raise ProviderError('invalid_request') from None
            try:
                directory = self._cloud_dir(create=not delete)
                try:
                    if delete:
                        if outgoing:
                            guard, _ = self._model_safety_snapshot()
                            if not guard.unavailable:
                                self._remember_models_to_withhold(directory, outgoing)
                        os.unlink(self.CLOUD_FILE, dir_fd=directory)
                    else:
                        previous, _ = self._read_model_safety(directory)
                        had_marker = self._model_safety_marker_present()
                        try:
                            self._remember_models_to_withhold(directory, (*outgoing, *incoming))
                            self._write_private_json(directory, self.CLOUD_FILE, payload)
                        except (OSError, ValueError, RecursionError):
                            # Reverting deny metadata is safe only when the exact
                            # previously read credential entry still holds authority.
                            try:
                                observed = self._saved_cloud(())
                                if observed != (saved, saved_stamp):
                                    raise ValueError('credential publication is ambiguous')
                                self._restore_model_safety(directory, previous, had_marker)
                            except (OSError, ValueError, RecursionError, ProviderError):
                                raise ProviderError('credentials_recovery_required') from None
                            raise
                    try:
                        os.fsync(directory)
                    except OSError:
                        # The rename/unlink has already happened. Never report
                        # this as a pre-commit abort, and never retry it here.
                        raise ProviderError('credentials_commit_uncertain') from None
                finally:
                    os.close(directory)
            except FileNotFoundError:
                if not delete:
                    raise ProviderError('credentials_unavailable') from None
                if 'ollama_cloud' in owner.records:
                    raise ProviderError('credentials_managed') from None
            except (OSError, ValueError, RecursionError):
                raise ProviderError('credentials_unavailable') from None
            result = self.connections_view()
            expected = ('not_configured','owner_managed','storage_unavailable','binding_conflict') if delete else ('saved',)
            if result['ollama_cloud']['status'] not in expected or delete and result['ollama_cloud']['removable']:
                raise ProviderError('credentials_unavailable')
            return result

    @staticmethod
    async def _json(base, path, *, payload=None, key=None, pre_dispatch_only=False):
        # Bounded non-streaming transport adapted from the previous provider worktree.
        async with ClientSession(timeout=ClientTimeout(total=25 if payload else 4, connect=3),
                                 trust_env=False, cookie_jar=DummyCookieJar()) as client:
            try:
                async with client.request('POST' if payload is not None else 'GET', base + path,
                        json=payload, headers={'Authorization':'Bearer ' + key} if key else None,
                        allow_redirects=False) as response:
                    if response.status != 200:
                        raise ProviderError({401:'auth_failed',403:'auth_failed',402:'budget_or_rate',
                            429:'budget_or_rate',404:'model_unavailable',
                            503:'invalid_response' if pre_dispatch_only else 'provider_unavailable'
                            }.get(response.status, 'invalid_response'))
                    raw = bytearray()
                    async for chunk in response.content.iter_chunked(8192):
                        raw.extend(chunk)
                        if len(raw) > 256 * 1024:
                            raise ValueError()
                    data = json.loads(raw, object_pairs_hook=unique_fields)
                    if not isinstance(data, dict):
                        raise ValueError()
                    return data
            except ClientConnectorError as exc:
                code = ('provider_unavailable' if getattr(exc.os_error,'errno',None) == errno.ECONNREFUSED
                        else 'invalid_response')
                raise ProviderError(code) from None
            except (TimeoutError, ClientError, ValueError, RecursionError):
                raise ProviderError('invalid_response') from None

    async def _local_models(self, local_running):
        if not local_running:
            raise ProviderError('provider_unavailable')
        tags = (await self._json(LOCAL_URL, '/api/tags')).get('models')
        if not isinstance(tags, list) or not all(isinstance(row, dict) for row in tags):
            raise ProviderError('invalid_response')
        blocked = {name for row in tags if _remote_row(row) for name in (row.get('name'),row.get('model')) if _model(name)}
        return list(dict.fromkeys(name for row in tags if not _remote_row(row)
            and _model(name := row.get('name', row.get('model'))) and name not in blocked))[:100]

    def _settings_connections(self):
        return self._scope_connections(self._connections())

    def assist_connections(self):
        return self._settings_connections()[1]

    def _scope_connections(self, app):
        owner = self._assist_owner()
        app_reserved = self._machine_keys | set(owner.sensitive)
        assist_reserved = self._machine_keys | set(app.sensitive)
        sensitive = tuple(sorted(app_reserved | assist_reserved))
        # Compare before filtering either scope: a key in both files cannot
        # authorize either destination, even with no shared models.
        app = replace(app, records={name: row for name, row in app.records.items() if row[0] not in app_reserved},
                      stamp=(app.stamp, owner.stamp), sensitive=sensitive)
        assist = Binding(stamp=owner.stamp, sensitive=sensitive, model_redaction=app.model_redaction)
        if self.assist_text_enabled and set(owner.records) == {'openai'}:
            key, models = owner.records['openai']
            if key not in assist_reserved:
                assist = replace(assist, owner_providers=frozenset({'openai'}),
                                 public_assist_models=frozenset(m for m in models if _assist_public_version(m)))
                models = tuple(m for m in models if assist.permits_provider_model('openai', m))
                assist = replace(assist, records={'openai': (key, models)})
        return app, assist

    async def _catalog(self, local_running, connections, assist):
        try:
            local = await self._local_models(local_running)
            local = [m for m in local if connections.permits_model(m)]
            status = 'ready' if local else 'unavailable'
        except ProviderError:
            local, status = [], 'unavailable'
        def app_models(name):
            return [model for model in connections.records.get(name, ('', ()))[1]
                    if connections.permits_provider_model(name, model)]

        def entry(models):
            return {'status': 'ready' if models else 'not_configured', 'models': models}

        app_openai = app_models('openai')
        assist_openai = list(assist.records.get('openai', ('', ()))[1])
        # The picker can select an admitted model from either scope. The turn
        # handlers still verify their own fresh binding independently.
        openai = entry(list(dict.fromkeys([*app_openai, *assist_openai])))
        if self.assist_text_enabled:
            openai.update(app_models=app_openai, assist_models=assist_openai)
        return {'ollama_local': {'status': status, 'models': local},
                'ollama_cloud': entry(app_models('ollama_cloud')),
                'openai': openai}

    async def view(self, local_running):
        async with self.lock:
            prefs = self.read()
            connections, assist = self._settings_connections()
            providers = await self._catalog(local_running, connections, assist)
            if self._settings_connections() != (connections, assist):
                raise ProviderError('preferences_changed')
            return self._view(prefs, connections, assist, providers)

    def _view(self, prefs, connections, assist, providers):
        # A restored preference is just a reference, never a trusted source of
        # model metadata. Resolve it against the current admitted catalog, even
        # if the provider is missing, invalid, or the choice has not changed.
        chosen = {slot: prefs[slot] if self._selectable(prefs[slot], providers) else None
                  for slot in ('primary', 'fallback')}
        if chosen['primary'] is None:
            chosen['fallback'] = None
        withheld = {slot:prefs[slot] is not None and chosen[slot] is None for slot in chosen}
        return chosen | {'revision':self._revision(prefs, connections, assist), 'providers':providers,
                         'recommendations':RECOMMENDATIONS, 'withheld':withheld,
                         'assist_text':self.assist_selection_status(prefs),
                         'default_local_model':_default_local(providers['ollama_local']['models'])}

    @staticmethod
    def _selectable(selected, providers):
        return selected is None or selected['model'] in providers[selected['provider']]['models']

    async def save(self, payload, local_running):
        if not isinstance(payload, dict):
            raise ProviderError('invalid_request')
        supplied = 'settings_revision' in payload
        revision = payload.get('settings_revision')
        payload = {key: value for key, value in payload.items() if key != 'settings_revision'}
        if not _preferences(payload):
            raise ProviderError('invalid_request')
        async with self.lock:
            if self.turn_slot.locked():
                raise ProviderError('settings_busy')
            prefs = self.read()  # Never overwrite an unreadable or invalid preferences file.
            connections, assist = self._settings_connections()
            if supplied or self.assist_selection_status(prefs) == 'legacy_conflict':
                if revision != self._revision(prefs, connections, assist):
                    raise ProviderError('preferences_changed')
            providers = await self._catalog(local_running, connections, assist)
            if self._settings_connections() != (connections, assist):
                raise ProviderError('preferences_changed')
            if self.turn_slot.locked():
                raise ProviderError('settings_busy')
            if not all(self._selectable(selected, providers) for selected in payload.values()):
                raise ProviderError('model_unavailable')
            if self.read() != prefs:
                raise ProviderError('preferences_changed')
            record = payload | {'generation':secrets.token_hex(16)}
            if prefs.get('assist_legacy_resolved') or self._legacy_assist_models is not None:
                record['assist_legacy_resolved'] = True
            view = self._view(record, connections, assist, providers)
            try:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=self.path.parent,
                                                 prefix='.styx-', delete=False) as stream:
                    temp = Path(stream.name)
                    try:
                        json.dump(record, stream, sort_keys=True)
                        stream.flush()
                        os.fsync(stream.fileno())
                        os.replace(temp, self.path)
                    finally:
                        temp.unlink(missing_ok=True)
            except OSError:
                raise ProviderError('preferences_unavailable') from None
            if self.read() != record:
                raise ProviderError('preferences_unavailable')
            return view

    async def _text(self, selected, text, connections, local_running, prompt, *,
                    check_current=None, pre_dispatch_only=False, default_local=False):
        provider, model = selected['provider'], selected['model']
        if not connections.permits_provider_model(provider, model):
            raise ProviderError('invalid_request')
        messages = [{'role':'system','content':prompt},{'role':'user','content':text}]
        body = {'model':model,'messages':messages,'stream':False,'options':{'num_predict':384}}
        if provider == 'ollama_local':
            installed = await self._local_models(local_running)
            if default_local and model != _default_local([m for m in installed if connections.permits_model(m)]):
                raise ProviderError('preferences_changed')
            if model not in installed:
                raise ProviderError('model_unavailable')
            if check_current:
                check_current()
            if model in ('qwen3:0.6b','qwen3:8b'):
                body['think'] = False
            data = await self._json(LOCAL_URL, '/api/chat', payload=body)
        else:
            if check_current:
                check_current()
            key, allowed = connections.records.get(provider, ('',()))
            if not key:
                raise ProviderError('provider_not_configured')
            if model not in allowed:
                raise ProviderError('model_unavailable')
            if provider == 'openai':
                data = await self._json(OPENAI_URL, '/responses', key=key,
                    pre_dispatch_only=pre_dispatch_only, payload={'model':model,'input':text,
                    'instructions':prompt,'store':False,'max_output_tokens':384})
            else:
                data = await self._json(CLOUD_URL, '/chat', key=key, payload=body)
        if data.get('model') != model:
            raise ProviderError('invalid_response')
        if provider == 'openai':
            rows = data.get('output')
            if (data.get('status') != 'completed' or not isinstance(rows, list) or any(
                    not isinstance(row, dict) or row.get('type') not in ('reasoning','message') for row in rows)):
                raise ProviderError('invalid_response')
            replies = [row for row in rows if row.get('type') == 'message']
            if (len(replies) != 1 or replies[0].get('role') != 'assistant'
                    or not isinstance(parts := replies[0].get('content'), list) or len(parts) != 1
                    or not isinstance(part := parts[0], dict) or part.get('type') != 'output_text'):
                raise ProviderError('invalid_response')
            answer = part.get('text')
        else:
            message = data.get('message')
            if (data.get('done') is not True or data.get('done_reason') not in (None,'stop')
                    or (provider == 'ollama_local' and _remote_row(data))
                    or not isinstance(message, dict) or message.get('role') != 'assistant'
                    or message.get('tool_calls')):
                raise ProviderError('invalid_response')
            answer = message.get('content')
        if not isinstance(answer, str):
            raise ProviderError('invalid_response')
        answer = re.split(r'</think\s*>', answer, flags=re.IGNORECASE)[-1].strip()
        if not answer or re.search(r'<think\b', answer, re.IGNORECASE):
            raise ProviderError('invalid_response')
        for key in connections.sensitive:
            answer = answer.replace(key, '[Schlüssel entfernt]')
        return answer[:5000]

    async def route_text(self, preferences, text, connections, local_running, prompt, *,
                         read_connections, consent, pre_dispatch_only=False, default_model=None):
        def check_current():
            if self.read() != preferences or read_connections() != connections:
                raise ProviderError('preferences_changed')

        primary, fallback = preferences['primary'], preferences['fallback']
        if primary is None:
            primary = {'provider': 'ollama_local', 'model': default_model}
        if any(key in text for key in connections.sensitive):
            raise ProviderError('invalid_request')
        if primary['provider'] != 'ollama_local' and not consent:
            raise ProviderError('cloud_consent_required')
        if self.turn_slot.locked():
            raise ProviderError('busy')
        async with self.turn_slot:
            check_current()
            selected, reason = primary, None
            try:
                answer = await self._text(primary, text, connections, local_running, prompt,
                                          check_current=check_current, pre_dispatch_only=pre_dispatch_only,
                                          default_local=default_model is not None)
            except ProviderError as exc:
                if exc.code != 'provider_unavailable' or fallback is None:
                    raise
                if fallback['provider'] != 'ollama_local' and not consent:
                    raise ProviderError('fallback_cloud_blocked') from None
                check_current()
                selected, reason = fallback, exc.code
                try:
                    answer = await self._text(fallback, text, connections, local_running, prompt,
                                              check_current=check_current, pre_dispatch_only=pre_dispatch_only)
                except ProviderError as fallback_error:
                    if fallback_error.code == 'preferences_changed':
                        raise
                    raise ProviderError('fallback_failed') from None
            check_current()
        return {'answer':answer, **selected, 'fallback_reason':reason,
                'mode':'local' if selected['provider'] == 'ollama_local' else 'cloud'}

    async def answer(self, payload, preferences, local_running, prompt, *, room_review=False):
        if (not isinstance(payload, dict) or set(payload) - {'messages','cloud_consent','settings_revision','default_local_model'}
                or not {'messages','cloud_consent','settings_revision'} <= payload.keys()
                or type(payload['cloud_consent']) is not bool
                or not isinstance(messages := payload['messages'], list) or len(messages) != 1
                or not isinstance(msg := messages[0], dict) or set(msg) != {'role','content'}
                or msg['role'] != 'user' or not bounded(msg['content'], 4000)):
            raise ProviderError('invalid_request')
        def read_connections():
            return self._settings_connections()[0]

        connections, assist = self._settings_connections()
        if payload['settings_revision'] != self._revision(preferences, connections, assist):
            raise ProviderError('preferences_changed')
        default = payload.get('default_local_model')
        if preferences['primary'] is None:
            if default not in LOCAL_MODELS or payload['cloud_consent']:
                raise ProviderError('invalid_request')
        elif 'default_local_model' in payload:
            raise ProviderError('invalid_request')
        if room_review:
            from .styx_zone_turn import zone_turn
            clarification=zone_turn(msg['content'])
            if clarification:return clarification
        return await self.route_text(preferences, msg['content'], connections, local_running, prompt,
                                     read_connections=read_connections, consent=payload['cloud_consent'],
                                     default_model=default)
