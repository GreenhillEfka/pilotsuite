"""Organization writes in the existing ContextStore and PlanStore database.

The zone revision is shared with roles and definitions. Mappings do not change
learning. Name-edit plans are durable, bounded and never blindly replayed.
"""
from __future__ import annotations
import asyncio
import json
import sqlite3
import time
import uuid
from contextlib import closing
from copy import deepcopy
from .organization import fingerprint, validate_saved
from .selections import InvalidSelection, SelectionConflict

PREFIX = 'organization_plan:'
MAX_PLANS = 100
NATIVE_LAB_KIND = 'native_lab_automation'
LAB_APPROVAL_CHANGED_BEFORE_SEND = 'approval_changed_before_send'


async def durable(fn, *args):
    task = asyncio.create_task(asyncio.to_thread(fn, *args))
    try:
        return await asyncio.shield(task)
    except asyncio.CancelledError:
        try: await task
        finally: raise


class OrganizationContextMixin:
    async def save_organization(self, zone_id, revision, profile):
        validate_saved(profile)
        return await durable(self._save_organization, zone_id, revision, profile)

    def _save_organization(self, zone_id, revision, profile):
        with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            if type(revision) is not int or not db.execute('SELECT 1 FROM habitus_zones WHERE zone_id=?',(zone_id,)).fetchone():
                raise InvalidSelection('Ungültige Zone oder Revision')
            if self.selections._read(db,zone_id)['revision'] != revision:
                raise SelectionConflict('Zone seit dem Öffnen geändert; Zuordnung nicht gespeichert')
            cfg = self.read(db,zone_id)
            if cfg.get('organization') == profile:
                return {'revision':revision,'changed':False}
            # Only this key changes. Evidence, detector, learning, roles and unknown fields survive.
            before = deepcopy(cfg.get('organization'))
            cfg['organization'] = deepcopy(profile)
            db.execute('INSERT OR REPLACE INTO zone_context VALUES (?,?)',(zone_id,json.dumps(cfg)))
            db.execute('INSERT OR REPLACE INTO zones VALUES (?,?)',(zone_id,revision+1))
            db.execute('INSERT INTO selection_journal(zone_id,revision,changes) VALUES (?,?,?)',
                       (zone_id,revision+1,json.dumps({'$organization':{'before':before,'profile_hash':fingerprint(profile)}})))
            self.selections.prune_journal(db)
            if self.read(db,zone_id)['organization'] != profile:
                raise RuntimeError('Funktionsprofil konnte nicht zurückgelesen werden')
            return {'revision':revision+1,'changed':True}


class OrganizationPlanMixin:
    # Reuses PlanStore's lock and ContextStore's DB. No second filesystem store.
    async def organization_plan_create(self, zone_id, revision, operations, *, kind='names', details=None):
        async with self._lock:
            return await durable(self._organization_plan_create,zone_id,revision,operations,kind,details)

    def _organization_plan_create(self, zone_id, revision, operations, kind, details):
        limits = {'names': 30, 'restore_names': 30, 'repair_review': 30, 'ontology': 30,
                  'presence_package': 30, 'presence_helper': 30, 'structure_labels': 501, NATIVE_LAB_KIND: 1}
        if not 1 <= len(operations) <= limits.get(kind, 0):
            raise InvalidSelection('Ungültiger oder leerer Ordnungsplan')
        plan={'id':uuid.uuid4().hex,'zone_id':zone_id,'revision':revision,'kind':kind,
              'created_at':time.time(),'expires_at':time.time()+900,'state':'preview',
              'operations':deepcopy(operations),'details':deepcopy(details or {})}
        plan['sha256']=fingerprint(plan)
        with closing(sqlite3.connect(self._context.path,timeout=10)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            self._organization_revision(db,plan)
            if kind == NATIVE_LAB_KIND:
                self._organization_lab_require_unclaimed(db, plan['details']['basis']['instance_id'])
            if db.execute('SELECT COUNT(*) FROM zone_meta WHERE key LIKE ?', (PREFIX+'%',)).fetchone()[0] >= MAX_PLANS:
                raise InvalidSelection('Planlimit erreicht; vorhandene Wiederherstellungsdaten werden nicht automatisch gelöscht')
            db.execute('INSERT INTO zone_meta VALUES (?,?)',(PREFIX+plan['id'],json.dumps(plan)))
        return plan

    def _organization_revision(self, db, plan):
        if not db.execute('SELECT 1 FROM habitus_zones WHERE zone_id=?',(plan['zone_id'],)).fetchone():
            raise SelectionConflict('Zone existiert nicht mehr')
        if self._context.selections._read(db,plan['zone_id'])['revision'] != plan['revision']:
            raise SelectionConflict('Zone geändert; neuen Plan erstellen')

    @staticmethod
    def _organization_lab_require_unclaimed(db, instance_id):
        # One outbound attempt per fixture instance, even across another ticket
        # or app process after a lost ACK. Only a claim known not to have been
        # handed to the adapter can release the fence.
        if db.execute("""SELECT 1 FROM zone_meta WHERE key LIKE ?
            AND json_extract(value,'$.kind') = ?
            AND json_extract(value,'$.details.basis.instance_id') = ?
            AND json_extract(value,'$.confirmed_at') IS NOT NULL
            AND json_extract(value,'$.operations[0].receipt.reason') IS NOT ?
            LIMIT 1""",
            (PREFIX+'%',NATIVE_LAB_KIND,instance_id,LAB_APPROVAL_CHANGED_BEFORE_SEND)).fetchone():
            raise SelectionConflict('Laborinstanz bereits beansprucht; keine Wiederholung')

    async def organization_plan_get(self, zone_id, plan_id):
        async with self._lock:
            return await durable(self._organization_plan_get,zone_id,plan_id)

    def _organization_plan_get(self,zone_id,plan_id):
        if not isinstance(plan_id,str) or len(plan_id)!=32 or any(c not in '0123456789abcdef' for c in plan_id):
            raise InvalidSelection('Ungültige Plan-ID')
        with closing(sqlite3.connect(self._context.path)) as db:
            row=db.execute('SELECT value FROM zone_meta WHERE key=?',(PREFIX+plan_id,)).fetchone()
            if not row: raise InvalidSelection('Plan nicht gefunden')
            plan=json.loads(row[0])
            if plan['zone_id']!=zone_id: raise InvalidSelection('Plan gehört zu einer anderen Zone')
            return plan

    async def organization_plans(self,zone_id):
        async with self._lock:
            return await durable(self._organization_plans,zone_id)

    def _organization_plans(self,zone_id):
        with closing(sqlite3.connect(self._context.path)) as db:
            plans=[json.loads(row[0]) for row in db.execute('SELECT value FROM zone_meta WHERE key LIKE ?',(PREFIX+'%',))]
            return sorted([p for p in plans if p['zone_id']==zone_id and p.get('kind')!=NATIVE_LAB_KIND],
                          key=lambda p:p['created_at'],reverse=True)

    async def organization_claim(self,zone_id,plan_id,sha256):
        async with self._lock:
            return await durable(self._organization_claim,zone_id,plan_id,sha256)

    async def organization_lab_consume(self,zone_id,plan_id,sha256,actor,instance_id,approval_id,*,discard=False):
        async with self._lock:
            return await durable(self._organization_claim,zone_id,plan_id,sha256,(actor,instance_id,approval_id,discard))

    def _organization_claim(self,zone_id,plan_id,sha256,lab=None):
        plan=self._organization_plan_get(zone_id,plan_id)
        if not isinstance(sha256,str) or plan['sha256']!=sha256:
            raise SelectionConflict('Plan-Prüfsumme stimmt nicht')
        if (plan['kind']==NATIVE_LAB_KIND) != (lab is not None):
            raise InvalidSelection('Laborticket benötigt eigenen Bestätigungspfad')
        if plan['kind']=='repair_review':
            raise InvalidSelection('Reparaturplan ist nur eine Vorschau, kein ausführbarer Auftrag')
        actor,instance_id,approval_id,discard=lab if lab is not None else (None,None,None,False)
        with closing(sqlite3.connect(self._context.path,timeout=10)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            latest=json.loads(db.execute('SELECT value FROM zone_meta WHERE key=?',(PREFIX+plan_id,)).fetchone()[0])
            if lab is not None:
                if (latest['kind'] != NATIVE_LAB_KIND or not approval_id
                        or approval_id != latest['details'].get('approval_id')
                        or actor != latest['details']['actor'] or instance_id != latest['details']['basis']['instance_id']):
                    raise InvalidSelection('Laborticket gehört zu anderer Sitzung oder Instanz')
                if latest['sha256'] != sha256:
                    raise SelectionConflict('Plan-Prüfsumme stimmt nicht')
            if latest['state'] != 'preview':
                return latest,False  # Durable receipt / unknown outcome: do not send again.
            if discard:
                latest['state']='discarded'
            else:
                self._organization_revision(db,latest)
                now=time.time()
                if now>latest['expires_at'] or (lab is not None and now==latest['expires_at']):
                    raise SelectionConflict('Vorschau abgelaufen; neu prüfen')
                latest['state']='applying'
                if lab is not None:
                    self._organization_lab_require_unclaimed(db, instance_id)
                    latest['confirmed_at']=now
                    latest['confirmed_by']=actor
                for op in latest['operations']: op['outcome']='sending' if lab is not None else 'pending'
            db.execute('UPDATE zone_meta SET value=? WHERE key=?',(json.dumps(latest),PREFIX+plan_id))
            return latest,True

    async def organization_progress(self,zone_id,plan_id,index,outcome,confirmed=None,*,lab_receipt=None):
        async with self._lock:
            return await durable(self._organization_progress,zone_id,plan_id,index,outcome,confirmed,lab_receipt)

    def _organization_progress(self,zone_id,plan_id,index,outcome,confirmed,lab_receipt):
        if outcome not in ('pending','sending','verified','conflict','unknown'):
            raise InvalidSelection('Ungültiger Bearbeitungszustand')
        plan=self._organization_plan_get(zone_id,plan_id)
        with closing(sqlite3.connect(self._context.path,timeout=10)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            plan=json.loads(db.execute('SELECT value FROM zone_meta WHERE key=?',(PREFIX+plan_id,)).fetchone()[0])
            operation=plan['operations'][index]
            if plan['kind']==NATIVE_LAB_KIND:
                if operation.get('outcome') not in ('sending','unknown'):
                    return plan  # Never downgrade terminal evidence during concurrent reconciliation.
                if lab_receipt is not None:
                    operation['receipt']=deepcopy(lab_receipt)
            operation['outcome']=outcome
            if confirmed is not None: operation['write_response_confirmed']=confirmed
            values=[x.get('outcome') for x in plan['operations']]
            plan['state']='verified' if all(v=='verified' for v in values) else 'attention' if any(v in ('unknown','conflict') for v in values) else 'applying'
            db.execute('UPDATE zone_meta SET value=? WHERE key=?',(json.dumps(plan),PREFIX+plan_id))
            return plan

    async def organization_receipt(self,zone_id,plan_id,index,receipt):
        async with self._lock:
            return await durable(self._organization_receipt,zone_id,plan_id,index,receipt)

    def _organization_receipt(self,zone_id,plan_id,index,receipt):
        self._organization_plan_get(zone_id,plan_id)
        if not isinstance(receipt,dict) or not receipt:
            raise InvalidSelection('Ungültiger Helferbeleg')
        with closing(sqlite3.connect(self._context.path,timeout=10)) as db,db:
            db.execute('BEGIN IMMEDIATE')
            plan=json.loads(db.execute('SELECT value FROM zone_meta WHERE key=?',(PREFIX+plan_id,)).fetchone()[0])
            if (plan['kind'] not in ('presence_package','presence_helper') and not (plan['kind']=='structure_labels' and plan['operations'][index].get('effect')=='create_zone_label') or
                    plan['operations'][index].get('outcome') not in ('sending','unknown')):
                raise SelectionConflict('Keine laufende Helferoperation')
            # Creation response and independent registry read-back are separate
            # evidence. Preserve both so a restart can prove ownership without
            # repeating an uncertain Home Assistant write.
            merged=deepcopy(plan['operations'][index].get('receipt') or {})
            merged.update(deepcopy(receipt))
            plan['operations'][index]['receipt']=merged
            db.execute('UPDATE zone_meta SET value=? WHERE key=?',(json.dumps(plan,allow_nan=False),PREFIX+plan_id))
            return plan
