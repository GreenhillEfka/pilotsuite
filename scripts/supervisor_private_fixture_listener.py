"""Test-only receipt and actual loopback HTTPS manifest consistency check.

No Supervisor client, options reader, remote URL, private endpoint, credentials
or production startup. A matching startup receipt predates the socket bind.
A matching TLS descriptor is not proof of that boot's process or Supervisor
delivery: the hosted controller must independently attest process/socket
identity and fresh Core human authority. Never use against a user's HA.
"""
import asyncio
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import ssl
import stat

from supervisor_private_fixture_start import FIXTURE_HOST, descriptor_valid, pairs

_HEX32 = re.compile(r"[a-f0-9]{32}\Z")
_DIGEST = re.compile(r"[a-f0-9]{64}\Z")
_PROTOCOL = "pilotsuite/native-presentation/1"
_RECEIPT_KEYS = {"fixture_only", "source_commit", "run_id", "boot_generation",
                 "options_public_fields_valid", "private_candidate_prepared",
                 "supervisor_proof", "human_authority_proof"}
_LIMIT = 2048


def _hex(value, pattern):
    return type(value) is str and pattern.fullmatch(value) is not None


def startup_receipt_matches(directory, *, descriptor, generation, prior_generations):
    """Check only one newly observed generation in a private fixture directory.

    prior_generations is the controller's snapshot from BEFORE this start.
    Generation must come from an independently observed fresh process in a
    hosted test; this local consistency check cannot establish that fact.
    """
    if (not descriptor_valid(descriptor) or not _hex(generation,_HEX32)
            or type(prior_generations) not in (tuple,frozenset)
            or len(prior_generations)>31 or any(not _hex(x,_HEX32) for x in prior_generations)
            or len(set(prior_generations))!=len(prior_generations) or generation in prior_generations):
        return False
    try:
        path=Path(directory).absolute()
        if path.resolve()!=path:return False
        root=os.open(path,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
        try:
            root_info=os.fstat(root)
            if stat.S_IMODE(root_info.st_mode)!=0o700 or root_info.st_uid!=os.geteuid():return False
            names=set(os.listdir(root))
            if not 1<=len(names)<=32 or any(not name.endswith(".json") or not _hex(name[:-5],_HEX32) for name in names):return False
            name=generation+".json"
            if names!={key+".json" for key in prior_generations}|{name}:return False
            fd=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=root)
            with os.fdopen(fd,"rb") as file:
                info=os.fstat(file.fileno())
                if (not stat.S_ISREG(info.st_mode) or stat.S_IMODE(info.st_mode)!=0o600
                        or info.st_uid!=os.geteuid() or info.st_nlink!=1 or not 1<=info.st_size<=_LIMIT):return False
                raw=file.read(_LIMIT+1);after=os.fstat(file.fileno())
                if (len(raw)!=info.st_size or after.st_mtime_ns!=info.st_mtime_ns or after.st_size!=info.st_size
                        or not os.path.samestat(info,os.stat(name,dir_fd=root,follow_symlinks=False))):return False
            if (names!=set(os.listdir(root)) or
                    not os.path.samestat(root_info,os.stat(path,follow_symlinks=False))):return False
            value=json.loads(raw.decode("ascii","strict"),object_pairs_hook=pairs)
            return (type(value) is dict and set(value)==_RECEIPT_KEYS and value["fixture_only"] is True
                    and value["source_commit"]==descriptor["source_commit"] and value["run_id"]==descriptor["run_id"]
                    and value["boot_generation"]==generation and value["options_public_fields_valid"] is True
                    and type(value["private_candidate_prepared"]) is bool and value["supervisor_proof"] is False
                    and value["human_authority_proof"] is False)
        finally:os.close(root)
    except (OSError,ValueError,TypeError,UnicodeError,RecursionError):return False


def _valid_manifest(raw, *, descriptor, app_instance, cards_sha256):
    if type(raw) is not bytes or not 1<=len(raw)<=_LIMIT:return False
    try:
        obj=json.loads(raw.decode("utf-8","strict"),object_pairs_hook=pairs)
        return obj=={"protocol":_PROTOCOL,"version":descriptor["app_version"],
                     "sha256":cards_sha256,"instance":app_instance}
    except (ValueError,UnicodeError,RecursionError):return False


async def _manifest_matches(port, descriptor, expected_manifest, ca, server_sha256):
    trust=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT);trust.minimum_version=ssl.TLSVersion.TLSv1_2
    trust.load_verify_locations(cadata=ca)
    if trust.get_ca_certs(binary_form=True)!=[ssl.PEM_cert_to_DER_cert(ca)] or trust.cert_store_stats()["x509_ca"]!=1:return False
    reader,writer=await asyncio.open_connection("127.0.0.1",port,ssl=trust,server_hostname=FIXTURE_HOST,limit=8192)
    try:
        tls=writer.get_extra_info("ssl_object");leaf=tls.getpeercert(binary_form=True) if tls else None
        if not leaf or sha256(leaf).hexdigest()!=server_sha256:return False
        request=(f"GET /presentation/v1/{descriptor['app_version']}/manifest.json HTTP/1.1\r\n"
                 f"Host: {FIXTURE_HOST}:{port}\r\nConnection: close\r\nAccept: application/json\r\n\r\n")
        writer.write(request.encode("ascii"));await writer.drain()
        header=await reader.readuntil(b"\r\n\r\n")
        if len(header)>8192:return False
        lines=header[:-4].split(b"\r\n")
        if lines[0]!=b"HTTP/1.1 200 OK":return False
        fields={}
        for line in lines[1:]:
            name,sep,value=line.partition(b":");name=name.lower()
            if not sep or name in fields:return False
            fields[name]=value.strip()
        length=fields.get(b"content-length",b"")
        if (b"transfer-encoding" in fields or not re.fullmatch(rb"[1-9][0-9]{0,3}",length)
                or int(length)>_LIMIT or fields.get(b"content-type",b"").split(b";",1)[0].strip()!=b"application/json"
                or fields.get(b"cache-control")!=b"no-store"):return False
        body=await reader.readexactly(int(length))
        return body==expected_manifest
    finally:
        writer.close()
        await writer.wait_closed()


async def check_loopback_fixture_listener(directory, *, descriptor, generation, prior_generations,
                                          port, expected_manifest, app_instance, cards_sha256,
                                          ca, server_sha256):
    """Local fixture check only: independent receipt and read-only TLS GET.

    Exact expected public bytes and leaf are independently supplied from the
    reviewed fixture artifact/identity. No remote host or private TLS client
    identity can be supplied. The existing public manifest has no boot nonce;
    even a matching listener is not proof of which process served it.
    """
    result={"status":"fixture_listener_unresolved","startup_receipt_matches":False,
            "listener_matches":False,"process_proof":False,
            "supervisor_proof":False,"human_authority_proof":False}
    result["startup_receipt_matches"]=startup_receipt_matches(directory,descriptor=descriptor,
        generation=generation,prior_generations=prior_generations)
    if (not result["startup_receipt_matches"] or type(port) is not int or not 1<=port<=65535
            or not _hex(app_instance,_HEX32) or not _hex(cards_sha256,_DIGEST)
            or not _hex(server_sha256,_DIGEST) or type(ca) is not str or not 1<=len(ca)<=16384
            or not _valid_manifest(expected_manifest,descriptor=descriptor,app_instance=app_instance,cards_sha256=cards_sha256)):
        return result
    try:
        result["listener_matches"]=await asyncio.wait_for(
            _manifest_matches(port,descriptor,expected_manifest,ca,server_sha256),5)
        if result["listener_matches"]:
            # Detect vanished/replaced receipt after the independent socket GET
            # as well; this still cannot establish a process identity.
            result["startup_receipt_matches"]=startup_receipt_matches(directory,descriptor=descriptor,
                generation=generation,prior_generations=prior_generations)
            if result["startup_receipt_matches"]:result["status"]="fixture_listener_matches"
    except (OSError,ValueError,TypeError,UnicodeError,ssl.SSLError,asyncio.TimeoutError,
            asyncio.IncompleteReadError,asyncio.LimitOverrunError):
        pass
    return result
