"""Private native PilotSuite presentation settings, keyed by the actual HA user."""
import asyncio
import re
from datetime import datetime,timezone
from time import monotonic
from uuid import uuid4
from collections.abc import Mapping


SCHEMA='pilotsuite/native-appearance/1'
DOMAIN='pilotsuite_single_action'
KEY=DOMAIN+'.appearance_profiles'
THEMES=('auto','light','dark')
DENSITIES=('comfortable','compact')
MAX_USERS=64
MAX_SAVEPOINTS=8
SAVEPOINT_SCHEMA="pilotsuite/native-appearance-savepoints/1"
MAX_REVISION=1000000000
_ID=re.compile(r'[0-9a-f]{32}\Z')


def valid_row(row):
    return (type(row) is dict and set(row)=={'theme','density','revision'} and row['theme'] in THEMES and
            row['density'] in DENSITIES and type(row['revision']) is int and 1<=row['revision']<=MAX_REVISION)


def default():return {'theme':'auto','density':'comfortable','revision':0}


def valid_point(point):
    try:
        return (type(point) is dict and set(point)=={'id','created_at','theme','density','source_revision'} and
                isinstance(point['id'],str) and _ID.fullmatch(point['id']) is not None and
                isinstance(point['created_at'],str) and len(point['created_at'])<=40 and datetime.fromisoformat(point['created_at']).utcoffset() is not None and
                point['theme'] in THEMES and point['density'] in DENSITIES and
                type(point['source_revision']) is int and 1<=point['source_revision']<=MAX_REVISION)
    except (ValueError,TypeError):return False


def valid_store(raw):
    if not (type(raw) is dict and set(raw) in ({'schema','profiles'},{'schema','profiles','savepoints'}) and raw['schema']==SCHEMA and
            type(raw['profiles']) is dict and len(raw['profiles'])<=MAX_USERS and
            all(isinstance(actor,str) and _ID.fullmatch(actor) and valid_row(row) for actor,row in raw['profiles'].items())):return False
    points=raw.get('savepoints',{})
    return (type(points) is dict and set(points)<=set(raw['profiles']) and all(type(rows) is list and len(rows)<=MAX_SAVEPOINTS and
        all(valid_point(row) and row['source_revision']<=raw['profiles'][actor]['revision'] for row in rows) and len({row['id'] for row in rows})==len(rows) for actor,rows in points.items()))


class AppearanceProfiles:
    def __init__(self,store,read_persisted):self.store=store;self.read_persisted=read_persisted;self.lock=asyncio.Lock();self.previews={}

    async def resolve(self,actor,*,save=None,still_authorized):
        if not isinstance(actor,str) or not _ID.fullmatch(actor):return None
        async with self.lock:
            if not await still_authorized():return None
            raw=await self.store.async_load()
            if raw is None:raw={'schema':SCHEMA,'profiles':{}}
            if not valid_store(raw) or not await still_authorized():return None
            row=raw['profiles'].get(actor,default())
            if save is not None:
                if (not isinstance(save,Mapping) or set(save)!={'theme','density','expected_revision'} or
                        save['theme'] not in THEMES or save['density'] not in DENSITIES or
                        type(save['expected_revision']) is not int or save['expected_revision']!=row['revision'] or
                        row['revision']>=MAX_REVISION or actor not in raw['profiles'] and len(raw['profiles'])>=MAX_USERS):return None
                if row['theme']!=save['theme'] or row['density']!=save['density']:
                    row={'theme':save['theme'],'density':save['density'],'revision':row['revision']+1}
                    updated={**raw,'profiles':{**raw['profiles'],actor:row}}
                    if not await still_authorized():return None
                    await self.store.async_save(updated)
                    # HA Store can log an I/O failure and return normally.
                    # Do not claim a saved setting without exact persistence.
                    if await self.read_persisted()!=updated:return None
            if not await still_authorized():return None
            return {'schema':SCHEMA,**row}

    async def savepoint(self,actor,session,*,operation,receipt,still_authorized):
        """Explicit settings-only operations, same Store/lock as profile writes."""
        if not isinstance(actor,str) or not _ID.fullmatch(actor) or session is None:return None
        async with self.lock:
            if not await still_authorized():return None
            raw=await self.store.async_load()
            if raw is None:raw={'schema':SCHEMA,'profiles':{}}
            if not valid_store(raw) or not await still_authorized():return None
            row=raw['profiles'].get(actor,default());all_points=raw.get('savepoints',{});points=all_points.get(actor,[])
            self.previews={token:record for token,record in self.previews.items() if record[-1]>monotonic()}
            def answer(**extra):return {'schema':SAVEPOINT_SCHEMA,'profile':{'schema':SCHEMA,**row},'points':points,'limit':MAX_SAVEPOINTS,**extra}
            if operation=='list':return answer() if not receipt else None
            if not isinstance(receipt,Mapping) or type(receipt.get('expected_revision')) is not int or receipt['expected_revision']!=row['revision']:return None
            if operation=='create':
                if set(receipt)!={'expected_revision'} or row['revision']==0 or len(points)>=MAX_SAVEPOINTS:return None
                point={'id':uuid4().hex,'created_at':datetime.now(timezone.utc).isoformat(),'theme':row['theme'],'density':row['density'],'source_revision':row['revision']}
                points=[*points,point];updated={**raw,'savepoints':{**all_points,actor:points}}
                if not await still_authorized():return None
                await self.store.async_save(updated)
                if await self.read_persisted()!=updated or not await still_authorized():return None
                return answer(created=point['id'])
            target=next((point for point in points if point['id']==receipt.get('point')),None)
            if target is None:return None
            if operation=='preview':
                if set(receipt)!={'expected_revision','point'} or row['revision']>=MAX_REVISION:return None
                self.previews={token:record for token,record in self.previews.items() if not (record[0]==actor and record[1] is session)}
                if len(self.previews)>=MAX_USERS:return None
                token=uuid4().hex;self.previews[token]=(actor,session,row.copy(),target.copy(),monotonic()+120)
                return answer(preview={'token':token,'point':target['id'],'from':{k:row[k] for k in ('theme','density')},
                    'to':{k:target[k] for k in ('theme','density')},'changed':any(row[k]!=target[k] for k in ('theme','density'))})
            if operation=='restore':
                if set(receipt)!={'expected_revision','point','token','confirmed'} or receipt['confirmed'] is not True or not isinstance(receipt['token'],str):return None
                token=receipt['token'];record=self.previews.get(token)
                if record is None or record[0]!=actor or record[1] is not session:return None
                del self.previews[token] # single use even if the remaining proof changed
                if record[2]!=row or record[3]!=target or record[4]<=monotonic() or row['revision']>=MAX_REVISION:return None
                if not any(row[k]!=target[k] for k in ('theme','density')):return None
                row={'theme':target['theme'],'density':target['density'],'revision':row['revision']+1}
                updated={**raw,'profiles':{**raw['profiles'],actor:row}}
                if not await still_authorized():return None
                await self.store.async_save(updated)
                if await self.read_persisted()!=updated or not await still_authorized():return None
                return answer(restored=target['id'])
            return None


def register_appearance_profile(hass,authorize):
    import probatio as vol
    from homeassistant.components import websocket_api as ws
    from homeassistant.helpers.storage import Store
    from homeassistant.exceptions import HomeAssistantError
    async def read_persisted():return await Store(hass,1,KEY,private=True,read_only=True).async_load()
    profiles=AppearanceProfiles(Store(hass,1,KEY,private=True,atomic_writes=True),read_persisted)

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/appearance_profile',vol.Optional('save'):{
        vol.Required('theme'):vol.In(THEMES),vol.Required('density'):vol.In(DENSITIES),
        vol.Required('expected_revision'):vol.All(int,vol.Range(min=0,max=MAX_REVISION))}})
    @ws.async_response
    async def profile(_hass,connection,msg):
        actor=await authorize(connection)
        if actor is None or actor.is_admin is not True:
            connection.send_error(msg['id'],'unavailable','Appearance profile unavailable');return
        async def current():
            latest=await authorize(connection)
            return latest is not None and latest.id==actor.id and latest.is_admin is True
        try:result=await profiles.resolve(actor.id,save=msg.get('save'),still_authorized=current)
        except (HomeAssistantError,OSError,ValueError,TypeError,RuntimeError):result=None
        if result is None:
            connection.send_error(msg['id'],'changed','Appearance profile unavailable or changed');return
        connection.send_result(msg['id'],result)

    @ws.require_admin
    @ws.websocket_command({'type':DOMAIN+'/appearance_savepoints',vol.Required('operation'):vol.In(('list','create','preview','restore')),
        vol.Optional('receipt'):{vol.Required('expected_revision'):vol.All(int,vol.Range(min=0,max=MAX_REVISION)),
            vol.Optional('point'):vol.All(str,vol.Length(min=32,max=32)),vol.Optional('token'):vol.All(str,vol.Length(min=32,max=32)),
            vol.Optional('confirmed'):bool}})
    @ws.async_response
    async def savepoints(_hass,connection,msg):
        actor=await authorize(connection)
        if actor is None or actor.is_admin is not True:
            connection.send_error(msg['id'],'unavailable','Appearance savepoint unavailable');return
        async def current():
            latest=await authorize(connection)
            return latest is not None and latest.id==actor.id and latest.is_admin is True
        try:result=await profiles.savepoint(actor.id,connection,operation=msg['operation'],receipt=msg.get('receipt'),still_authorized=current)
        except (HomeAssistantError,OSError,ValueError,TypeError,RuntimeError):result=None
        if result is None:
            connection.send_error(msg['id'],'changed','Appearance savepoint unavailable or changed');return
        connection.send_result(msg['id'],result)

    ws.async_register_command(hass,profile)
    ws.async_register_command(hass,savepoints)
