"""Opt-in transport for a trusted loopback Ollama running local weights only."""
from __future__ import annotations

from contextlib import closing
from http.client import HTTPConnection, HTTPException
import json
import math
import re

from .knowledge_query import EmbeddingUnavailable

_MAX_RESPONSE = 16 * 1024 * 1024


class OllamaEmbedder:
    """No proxy, redirects, remote hosts, default model, or model downloads.

    The operator must provide a local-only daemon (cloud disabled, no egress)
    and installed weights. Loopback transport does not sandbox the daemon.
    Never construct this from end-user parameters.
    """

    def __init__(self, model: str, *, port: int = 11434, timeout: float = 3.0):
        if (type(model) is not str or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}', model)
                or model.lower().endswith((':cloud', '-cloud'))
                or type(port) is not int or not 1 <= port <= 65535
                or type(timeout) not in (float, int) or not 0 < timeout <= 30 or not math.isfinite(timeout)):
            raise ValueError('invalid local Ollama configuration')
        self._model = model
        self._port = port
        self._timeout = timeout

    def __call__(self, batch: tuple[str, ...]):
        body = json.dumps({'model': self._model, 'truncate': False, 'input': batch}).encode('utf-8')
        try:
            with closing(HTTPConnection('127.0.0.1', self._port, timeout=self._timeout)) as conn:
                conn.request('POST', '/api/embed', body=body, headers={'Content-Type': 'application/json'})
                with conn.getresponse() as response:
                    if response.status != 200:
                        raise EmbeddingUnavailable('local Ollama request failed')
                    raw = response.read(_MAX_RESPONSE + 1)
                    if len(raw) > _MAX_RESPONSE:
                        raise EmbeddingUnavailable('local Ollama response too large')
            result = json.loads(raw)
        except (HTTPException, OSError, ValueError, RecursionError) as exc:
            raise EmbeddingUnavailable('local Ollama unavailable') from exc
        if not isinstance(result, dict) or 'embeddings' not in result:
            raise EmbeddingUnavailable('local Ollama response lacks embeddings')
        return result['embeddings']
