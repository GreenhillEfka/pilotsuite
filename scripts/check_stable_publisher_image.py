"""Explicit disposable container fixture; never imported by the App startup."""
import asyncio
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import socket
import ssl
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

from aiohttp import web, ClientSession, TCPConnector, ClientConnectorCertificateError
from aiohttp.abc import AbstractResolver
from pilotsuite import VERSION,stable_presentation_publisher as app
from pilotsuite.core.settings import Settings


class Resolver(AbstractResolver):
    async def resolve(self,host,port=0,family=socket.AF_INET):
        assert host in (app.HOST,'wrong.invalid')
        return [{'hostname':host,'host':'127.0.0.1','port':port,'family':socket.AF_INET,'proto':0,'flags':0}]
    async def close(self):pass


def witness(identity):
    directory=identity.directory
    assert stat.S_IMODE(directory.stat().st_mode)==0o700
    assert set(x.name for x in directory.iterdir())==app.FILES
    # Private disposable fixture witness. Never log the digest of a private
    # key, certificate contents, identity directory contents or raw payload.
    result={}
    for path in directory.iterdir():
        info=path.lstat()
        assert stat.S_ISREG(info.st_mode) and stat.S_IMODE(info.st_mode)==0o600 and info.st_nlink==1
        result[path.name]=[sha256(path.read_bytes()).hexdigest(),info.st_ino]
    return result


async def run(phase,expected,other):
    assert VERSION==expected and re.fullmatch(r'0\.1\.0-alpha\.[1-9][0-9]{0,3}',expected)
    settings=Settings.load()
    assert settings.canonical_build and not settings.supervisor_token
    assert settings.data_dir.is_dir()
    assert app.PUBLISHER_READY is False
    assert app.create_presentation_application(settings) is None
    assert app.provision_identity(settings.data_dir,confirmed=True) is None
    marker=settings.data_dir/'fixture-witness.json'
    if phase=='check-default':
        # The default App container must not begin serving the dormant route
        # on ordinary restart, even with an existing valid identity.
        assert marker.is_file()
        assert app.load_identity(settings.data_dir)
        assert json.loads(marker.read_text())['identity']==witness(app.load_identity(settings.data_dir))
        with socket.socket() as sock:
            sock.settimeout(1);assert sock.connect_ex(('127.0.0.1',app.PORT))!=0
        print('PASS dormant factory/port and unchanged private identity')
        return
    binary=shutil.which('openssl')
    assert binary and Path(binary).is_absolute(), 'Actual App image lacks the required OpenSSL binary'
    openssl=subprocess.run([binary,'version'],check=True,capture_output=True,text=True,timeout=10).stdout.strip()
    assert openssl.startswith('OpenSSL '), 'Unexpected TLS provisioner'
    with patch.object(app,'PUBLISHER_READY',True):
        if phase=='a':
            assert not marker.exists() and not (settings.data_dir/app.IDENTITY_DIR).exists()
            assert app.provision_identity(settings.data_dir,confirmed=False) is None
            identity=app.provision_identity(settings.data_dir,confirmed=True)
            assert identity
            with os.fdopen(os.open(marker,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600),'w') as out:
                json.dump({'identity':witness(identity),'layout':app.packaged_layout()},out)
        elif phase=='b':
            assert marker.is_file()
            identity=app.load_identity(settings.data_dir)
            assert identity and witness(identity)==json.loads(marker.read_text())['identity']
        else:raise AssertionError('unknown phase')
        assert app.load_identity(settings.data_dir)==identity
        bundle,server=app.create_presentation_application(settings)
        runner=web.AppRunner(bundle);await runner.setup()
        site=web.TCPSite(runner,'127.0.0.1',0,ssl_context=server)
        await site.start();port=site._server.sockets[0].getsockname()[1]
        trust=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT);trust.load_verify_locations(cadata=identity.ca)
        try:
            async with ClientSession(connector=TCPConnector(resolver=Resolver()),trust_env=False) as client:
                origin=f'https://{app.HOST}:{port}'
                base=origin+'/presentation/v1/'+expected
                async with client.get(base+'/manifest.json',ssl=trust) as response:
                    assert response.status==200;manifest=await response.json()
                async with client.get(base+'/cards.json',ssl=trust) as response:
                    assert response.status==200 and response.headers['Cache-Control']=='no-store'
                    raw=await response.read()
                assert manifest=={'protocol':app.PROTOCOL,'version':expected,'sha256':sha256(raw).hexdigest(),'instance':identity.instance}
                data=json.loads(raw)
                assert data['version']==expected and data['layout']==app.packaged_layout()
                first=json.loads(marker.read_text())['layout']
                expected_layout=first if phase=='a' else dict(first,order=list(reversed(first['order'])),
                    density='standard' if first['density']=='compact' else 'compact')
                assert data['layout']==expected_layout
                for url in (origin+'/presentation/v1/'+other+'/cards.json',origin+'/not-a-route',base+'/extra.json'):
                    async with client.get(url,ssl=trust) as response:assert response.status==404
                for forbidden in ({'headers':{'Authorization':'Bearer fixture'}},{'headers':{'Cookie':'fixture=1'}},{'params':{'q':'x'}}):
                    async with client.get(base+'/cards.json',ssl=trust,**forbidden) as response:assert response.status==403
                async with client.post(base+'/cards.json',ssl=trust) as response:assert response.status==405
                for url,context in ((base,ssl.create_default_context()),(base.replace(app.HOST,'wrong.invalid'),trust)):
                    try:
                        async with client.get(url+'/cards.json',ssl=context):pass
                    except ClientConnectorCertificateError:pass
                    else:raise AssertionError('Wrong TLS trust accepted')
        finally:await runner.cleanup()
        assert witness(identity)==json.loads(marker.read_text())['identity']
        if phase=='b':
            # Corrupt or foreign identity cannot be repaired automatically.
            # Separate scratch path: never mutate the original persistent data.
            with TemporaryDirectory(dir=settings.data_dir) as root:
                path=Path(root);(path/app.IDENTITY_DIR).symlink_to(identity.directory)
                assert app.load_identity(path) is None
                assert app.provision_identity(path,confirmed=True) is None
        print(f'PASS local TLS publisher {phase}: {expected}, {openssl}, public CA fingerprint {identity.fingerprint}, payload SHA256 {manifest["sha256"]}')


if __name__=='__main__':
    asyncio.run(asyncio.wait_for(run(*sys.argv[1:]),45))
