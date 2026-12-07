"""Lifecycle of the CPU-only, bundled Styx model server."""

import asyncio
import logging
import os
from pathlib import Path
import signal
import socket
import tempfile

from aiohttp import web

LOGGER = logging.getLogger(__name__)
OLLAMA = Path('/usr/bin/ollama')
MODELS = Path('/opt/ollama-models')
HOST = '127.0.0.1'
PORT = 11434
# Preserve the existing default, legacy choices and Assist cloud-fallback allowlist.
LOCAL_MODELS = ('qwen3:0.6b', 'qwen2.5:1.5b')
PREFERRED_OFFLINE_MODEL = 'qwen3:4b-instruct-2507-q4_K_M'
OFFLINE_PRIMARY_MODELS = (PREFERRED_OFFLINE_MODEL, *LOCAL_MODELS)
PRODUCT_OLLAMA_URL = f'http://{HOST}:{PORT}'
PROCESS = web.AppKey('bundled_ollama', asyncio.subprocess.Process)


def bundled_running(app):
    process = app.get(PROCESS)
    return process is not None and process.returncode is None


async def bundled_ollama(app):
    if not OLLAMA.is_file() or not MODELS.is_dir():
        LOGGER.warning('Bundled Styx runtime is absent; the chat is unavailable')
        yield
        return
    with tempfile.TemporaryDirectory(prefix='pilotsuite-ollama-', dir='/tmp') as sandbox:
        try:
            # Refuse a pre-existing server rather than adopting it as a fallback.
            with socket.socket() as probe:
                probe.bind((HOST, PORT))
            identity = {}
            if os.geteuid() == 0:
                os.chown(sandbox, 65534, 65534)
                identity = {'user': 65534, 'group': 65534, 'extra_groups': ()}
            # Never inherit Supervisor credentials, proxy variables, Ollama account
            # settings or a user home. The models are outside /data in the image.
            proc = await asyncio.create_subprocess_exec(
                str(OLLAMA), 'serve', cwd=sandbox, env={
                    'PATH': '/usr/bin:/bin', 'HOME': sandbox, 'TMPDIR': sandbox,
                    'LD_LIBRARY_PATH': '/opt/styx/glibc:/usr/lib/ollama',
                    'OLLAMA_HOST': f'{HOST}:{PORT}', 'OLLAMA_MODELS': str(MODELS),
                    'OLLAMA_NO_CLOUD': '1', 'OLLAMA_NOPRUNE': '1', 'OLLAMA_DEBUG': '0',
                    'OLLAMA_NUM_PARALLEL': '1', 'OLLAMA_MAX_LOADED_MODELS': '1',
                    'OLLAMA_CONTEXT_LENGTH': '3072', 'OLLAMA_VULKAN': '0',
                }, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL,
                start_new_session=True, **identity,
            )
        except (OSError, ValueError):
            LOGGER.warning('Bundled Styx runtime could not start; no fallback')
            yield
            return
        app[PROCESS] = proc
        LOGGER.info('Started private Styx model process (pid %d)', proc.pid)
        try:
            yield
        finally:
            if proc.returncode is None:
                try:
                    os.killpg(proc.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
                try:
                    await asyncio.wait_for(proc.wait(), 5)
                except TimeoutError:
                    try:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    await proc.wait()
