"""Private, single-Core SQLite ledger. No HA or device API dependency."""
from contextlib import closing, contextmanager
import os
import sqlite3

FOREIGN = 'unknown decision store format'


class Ledger:
    def __init__(self, path):
        self.path = path
        self.fence = path.with_suffix('.unclean')

    def _sync_directory(self):
        fd = os.open(self.path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)

    def begin_session(self):
        """Persist a boot fence *before* this process can rely on any grants."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        try:
            fd = os.open(self.fence, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            previous_unclean = True
        else:
            previous_unclean = False
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
        self._sync_directory()
        self.bootstrap()
        return previous_unclean

    def finish_session(self):
        """Only called after the guarded writer has been cleanly disabled."""
        self.fence.unlink()
        self._sync_directory()

    @contextmanager
    def _connect(self, mode):
        with closing(sqlite3.connect(f'{self.path.as_uri()}?mode={mode}', uri=True,
                                     timeout=0.25, autocommit=False)) as db, db:
            yield db

    def bootstrap(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        try:
            fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            with self._connect('ro') as db:
                self._epoch(db)
            return
        os.close(fd)
        with self._connect('rw') as db:
            db.execute('CREATE TABLE state (singleton INTEGER PRIMARY KEY CHECK (singleton=1),'
                       ' epoch INTEGER NOT NULL CHECK(epoch>=0)) STRICT')
            db.execute('INSERT INTO state VALUES (1, 0)')
            db.execute('CREATE TABLE grants (actor TEXT NOT NULL, zone TEXT NOT NULL,'
                       ' registry TEXT NOT NULL, action TEXT NOT NULL'
                       " CHECK(action IN ('turn_on', 'turn_off')), revision TEXT NOT NULL,"
                       ' PRIMARY KEY (actor, zone, registry, action, revision)) STRICT')
            db.execute('PRAGMA user_version=1')

    @staticmethod
    def _epoch(db):
        if db.execute('PRAGMA user_version').fetchone() != (1,):
            raise sqlite3.DatabaseError(FOREIGN)
        row = db.execute('SELECT epoch FROM state WHERE singleton=1').fetchone()
        if row is None or type(row[0]) is not int or row[0] < 0:
            raise sqlite3.DatabaseError(FOREIGN)
        return row[0]

    def decision(self, key):
        with self._connect('ro') as db:
            epoch = self._epoch(db)
            if key[3]=='set_percent':
                if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='percent_grants'").fetchone():return None
                return epoch if db.execute('SELECT 1 FROM percent_grants WHERE actor=? AND zone=? AND registry=? AND action=? AND revision=?',key).fetchone() else None
            if key[3]=='set_lux':
                if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='lux_grants'").fetchone():return None
                return epoch if db.execute('SELECT 1 FROM lux_grants WHERE actor=? AND zone=? AND registry=? AND action=? AND revision=?',key).fetchone() else None
            if key[3]=='end_zone':
                if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='shutdown_grants'").fetchone():return None
                return epoch if db.execute('SELECT 1 FROM shutdown_grants WHERE actor=? AND zone=? AND registry=? AND action=? AND revision=?',key).fetchone() else None
            if key[3] in ('set_minutes','set_brightness'):
                if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='parameters'").fetchone():return None
                return epoch if db.execute('SELECT 1 FROM parameters WHERE actor=? AND zone=? AND registry=? AND action=? AND revision=?',key).fetchone() else None
            row = db.execute('SELECT 1 FROM grants WHERE actor=? AND zone=? AND registry=?'
                             ' AND action=? AND revision=?', key).fetchone()
            return epoch if row else None

    def grant_snapshot(self, keys):
        """Read one policy epoch and the exact existing ordinary grants."""
        keys = self._ordinary_batch(keys)
        with self._connect('ro') as db:
            epoch = self._epoch(db)
            present = frozenset(key for key in keys if db.execute(
                'SELECT 1 FROM grants WHERE actor=? AND zone=? AND registry=? AND action=? AND revision=?',
                key).fetchone())
            return epoch, present

    @staticmethod
    def _ordinary_batch(keys):
        if (type(keys) not in (tuple, list) or not 1 <= len(keys) <= 512
                or any(type(key) is not tuple or len(key) != 5
                       or any(type(part) is not str or not 1 <= len(part) <= 255 for part in key)
                       or key[3] not in ('turn_on', 'turn_off') for key in keys)
                or len({key[0] for key in keys}) != 1
                or len({key[1] for key in keys}) > 13
                or len(set(keys)) != len(keys)):
            raise ValueError('invalid ordinary grant batch')
        return tuple(keys)

    def grant_batch(self, keys, expected_epoch):
        """Insert an explicitly reviewed ordinary batch, or make no change.

        Authorization and live binding checks belong to the caller. The
        caller must hold the Decisions guard across validation and write.
        """
        keys = self._ordinary_batch(keys)
        if type(expected_epoch) is not int or expected_epoch < 0:
            raise ValueError('invalid grant epoch')
        with self._connect('rw') as db:
            if self._epoch(db) != expected_epoch:
                return None
            changed = db.execute(
                'UPDATE state SET epoch=epoch+1 WHERE singleton=1 AND epoch=?',
                (expected_epoch,)).rowcount
            if changed != 1:
                return None
            db.executemany('INSERT INTO grants VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING', keys)
            return self._epoch(db)

    def discard_batch(self, keys, expected_epoch):
        """Remove only the just-created rows if the final authority check fails."""
        keys = self._ordinary_batch(keys)
        if type(expected_epoch) is not int or expected_epoch < 0:raise ValueError('invalid grant epoch')
        with self._connect('rw') as db:
            if self._epoch(db) != expected_epoch:return None
            if db.execute('UPDATE state SET epoch=epoch+1 WHERE singleton=1 AND epoch=?',
                          (expected_epoch,)).rowcount != 1:return None
            db.executemany('DELETE FROM grants WHERE actor=? AND zone=? AND registry=? AND action=? AND revision=?',keys)
            return self._epoch(db)

    def end_adoption_snapshot(self, zone, registry):
        # Never restore roles when ANY earlier still-stored grant for this
        # original could become effective again, including another actor.
        if any(type(part) is not str or not 1<=len(part)<=255 for part in (zone,registry)):
            raise ValueError('invalid original shutdown scope')
        with self._connect('ro') as db:
            epoch=self._epoch(db)
            exists=db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='shutdown_grants'").fetchone()
            prior=bool(exists and db.execute('SELECT 1 FROM shutdown_grants WHERE zone=? AND registry=? LIMIT 1',(zone,registry)).fetchone())
            return epoch,prior

    def change(self, verb, key, expected_epoch=None):
        # Only the explicitly reviewed original-script adoption uses this
        # conditional grant. Existing change callers retain their contract.
        if expected_epoch is not None and (type(expected_epoch) is not int or expected_epoch<0
                or verb!='grant' or type(key) is not tuple or len(key)!=5 or key[3]!='end_zone'):
            raise ValueError('invalid conditional shutdown grant')
        with self._connect('rw') as db:
            self._epoch(db)
            if expected_epoch is not None and db.execute(
                    'UPDATE state SET epoch=epoch+1 WHERE singleton=1 AND epoch=?',(expected_epoch,)).rowcount!=1:
                return None
            if verb in ('grant','revoke') and key[3]=='set_percent':
                db.execute("CREATE TABLE IF NOT EXISTS percent_grants (actor TEXT NOT NULL, zone TEXT NOT NULL, registry TEXT NOT NULL, action TEXT NOT NULL CHECK(action='set_percent'),revision TEXT NOT NULL, PRIMARY KEY(actor,zone,registry,action,revision)) STRICT")
                db.execute(('INSERT OR IGNORE INTO percent_grants VALUES (?,?,?,?,?)' if verb=='grant' else 'DELETE FROM percent_grants WHERE actor=? AND zone=? AND registry=? AND action=? AND revision=?'),key)
            elif verb in ('grant','revoke') and key[3]=='set_lux':
                db.execute("CREATE TABLE IF NOT EXISTS lux_grants (actor TEXT NOT NULL, zone TEXT NOT NULL, registry TEXT NOT NULL, action TEXT NOT NULL CHECK(action='set_lux'),revision TEXT NOT NULL, PRIMARY KEY(actor,zone,registry,action,revision)) STRICT")
                db.execute(('INSERT OR IGNORE INTO lux_grants VALUES (?,?,?,?,?)' if verb=='grant' else 'DELETE FROM lux_grants WHERE actor=? AND zone=? AND registry=? AND action=? AND revision=?'),key)
            elif verb in ('grant','revoke') and key[3]=='end_zone':
                db.execute("CREATE TABLE IF NOT EXISTS shutdown_grants (actor TEXT NOT NULL, zone TEXT NOT NULL, registry TEXT NOT NULL, action TEXT NOT NULL CHECK(action='end_zone'),revision TEXT NOT NULL, PRIMARY KEY(actor,zone,registry,action,revision)) STRICT")
                db.execute(("INSERT OR IGNORE INTO shutdown_grants VALUES (?,?,?,?,?)" if verb=='grant' else "DELETE FROM shutdown_grants WHERE actor=? AND zone=? AND registry=? AND action=? AND revision=?"),key)
            elif verb in ('grant','revoke') and key[3] in ('set_minutes','set_brightness'):
                db.execute("CREATE TABLE IF NOT EXISTS parameters (actor TEXT NOT NULL, zone TEXT NOT NULL, registry TEXT NOT NULL, action TEXT NOT NULL CHECK(action IN ('set_minutes','set_brightness')),revision TEXT NOT NULL, PRIMARY KEY(actor,zone,registry,action,revision)) STRICT")
                db.execute(("INSERT OR IGNORE INTO parameters VALUES (?,?,?,?,?)" if verb=='grant' else "DELETE FROM parameters WHERE actor=? AND zone=? AND registry=? AND action=? AND revision=?"),key)
            elif verb == 'grant':
                db.execute('INSERT OR IGNORE INTO grants VALUES (?,?,?,?,?)', key)
            elif verb == 'revoke':
                db.execute('DELETE FROM grants WHERE actor=? AND zone=? AND registry=?'
                           ' AND action=? AND revision=?', key)
            elif verb == 'stop':
                db.execute('DELETE FROM grants')
                if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='percent_grants'").fetchone():
                    db.execute('DELETE FROM percent_grants')
                if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='lux_grants'").fetchone():
                    db.execute('DELETE FROM lux_grants')
                if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='shutdown_grants'").fetchone():
                    db.execute('DELETE FROM shutdown_grants')
                if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='parameters'").fetchone():
                    db.execute('DELETE FROM parameters')
            else:
                raise ValueError('unknown decision operation')
            if expected_epoch is None:db.execute('UPDATE state SET epoch=epoch+1 WHERE singleton=1')
            return self._epoch(db)
