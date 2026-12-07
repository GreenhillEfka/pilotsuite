"""Image build only: materialize the pinned Ollama packages."""

import hashlib
import json
from pathlib import Path
import re
from urllib.request import build_opener, ProxyHandler

MANIFESTS = {
    ('qwen3', '0.6b'): '6f76d4346c34ba89df6e137fb661b4bb4daf322c1151b6ef0dfda981070a851f',
    ('qwen2.5', '1.5b'): 'f2b0a490f661d58f20c4b98e5797ecf55e6e96293a88b71e96e7cc389f658f7e',
    ('qwen3', '4b-instruct-2507-q4_K_M'): '0edcdef34593eac1aa2be9c7d06c432dcf81945adca5eca2f27662c18f168ba0',
}


def main():
    out = Path('/opt/ollama-models')
    blobs = out / 'blobs'
    blobs.mkdir(parents=True, exist_ok=False)
    opener = build_opener(ProxyHandler({}))  # no inherited proxy or authentication
    verified = {}
    for (model, tag), expected in MANIFESTS.items():
        manifest = (Path('manifests') / model / tag).read_bytes()
        if hashlib.sha256(manifest).hexdigest() != expected:
            raise ValueError(f'Unverified model manifest: {model}:{tag}')
        items = json.loads(manifest)
        for item in [items['config'], *items['layers']]:
            digest, size = item['digest'], item['size']
            if not re.fullmatch(r'sha256:[a-f0-9]{64}', digest) or type(size) is not int or size < 1:
                raise ValueError('Invalid blob metadata')
            target = blobs / digest.replace(':', '-')
            if digest in verified:
                if verified[digest] != size:
                    raise ValueError(f'Inconsistent blob size: {digest}')
                continue
            url = f'https://registry.ollama.ai/v2/library/{model}/blobs/{digest}'
            hashed = hashlib.sha256()
            total = 0
            # Signed CDN redirects are necessary to fetch public build assets. The
            # pinned digest and size, not the CDN response, authorize every byte.
            with opener.open(url, timeout=90) as response, target.open('xb') as dest:
                while chunk := response.read(1024 * 1024):
                    total += len(chunk)
                    if total > size:
                        raise ValueError(f'Unexpected blob size: {digest}')
                    hashed.update(chunk)
                    dest.write(chunk)
            if total != size or digest != 'sha256:' + hashed.hexdigest():
                raise ValueError(f'Unexpected blob content: {digest}')
            verified[digest] = size
        dest = out / 'manifests/registry.ollama.ai/library' / model / tag
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(manifest)
        print(f'{model}:{tag} sha256:{expected}', flush=True)


if __name__ == '__main__':
    main()
