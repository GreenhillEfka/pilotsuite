"""Read exact pinned public Core manifests, do not import Core or product.
Restrict provisioning to actual default/explicit fixture domains, their declared
requirements dependency+after-dependency+discovery closure, and default TOTP.
No guessed packages, no all-integrations installation, no runtime permissions.
"""
import argparse
import ast
import hashlib
import importlib.metadata as md
import json
from pathlib import Path
import re
import subprocess as sp

COMMIT='88cf139e2cae5a6b00e7c4ee747b0cf28178b572'
TREE='f8acf2f6ed4339d4d5f0892394c280404efd0252'
PATHS={'bootstrap':'homeassistant/bootstrap.py','core_config':'homeassistant/core_config.py','platforms':'homeassistant/generated/entity_platforms.py','requirements':'homeassistant/requirements.py','totp':'homeassistant/auth/mfa_modules/totp.py','mfa_loader':'homeassistant/auth/mfa_modules/__init__.py'}
EXPLICIT={'homeassistant','persistent_notification','http','api','websocket_api','config','frontend','group','network','sensor','binary_sensor'}


def require(ok,message):
    if not ok:raise ValueError(message)


def blob(data):return hashlib.sha1(f'blob {len(data)}\0'.encode()+data).hexdigest()


def pinned(root,path,digest):
    f=root/path
    require(f.is_file() and not f.is_symlink() and f.resolve()==f,'missing or redirected pinned Core file')
    raw=f.read_bytes();require(blob(raw)==digest,'pinned Core blob mismatch')
    return raw


def assignment(tree,name):
    found=[]
    for node in tree.body:
        if isinstance(node,ast.Assign) and len(node.targets)==1 and isinstance(node.targets[0],ast.Name) and node.targets[0].id==name:found.append(node.value)
        elif isinstance(node,ast.AnnAssign) and isinstance(node.target,ast.Name) and node.target.id==name:found.append(node.value)
    require(len(found)==1,'native source assignment missing/ambiguous')
    return found[0]


def native_roots(bootstrap,platforms):
    enums=[node for node in ast.parse(platforms).body if isinstance(node,ast.ClassDef) and node.name=='EntityPlatforms']
    require(len(enums)==1,'native platform list missing')
    values={ast.literal_eval(node.value) for node in enums[0].body if isinstance(node,ast.Assign)}
    core=ast.parse(bootstrap);default=assignment(core,'DEFAULT_INTEGRATIONS')
    require(isinstance(default,ast.Set),'unexpected native default set')
    domains=set(ast.literal_eval(assignment(core,'CORE_INTEGRATIONS')))|EXPLICIT
    for node in default.elts:
        if isinstance(node,ast.Constant) and type(node.value) is str:domains.add(node.value)
        elif isinstance(node,ast.Starred) and isinstance(node.value,ast.BinOp) and isinstance(node.value.op,ast.Sub) and isinstance(node.value.left,ast.Name) and node.value.left.id=='BASE_PLATFORMS':
            remove=ast.literal_eval(node.value.right);require(remove=={'calendar','todo'},'unexpected platform exclusion');domains.update(values-remove)
        else:raise ValueError('unexpected default domain source expression')
    return domains


def source_plan(root,plan):
    require(plan['core_commit']==COMMIT and plan['core_tree']==TREE and set(plan['source_blobs'])==set(PATHS),'wrong bootstrap source identity')
    blobs={key:pinned(root,path,plan['source_blobs'][key]) for key,path in PATHS.items()}
    roots=native_roots(blobs['bootstrap'],blobs['platforms']);require(roots==set(plan['roots']) and len(roots)==len(plan['roots'])==89,'native bootstrap root mismatch')
    discovery=ast.literal_eval(assignment(ast.parse(blobs['requirements']),'DISCOVERY_INTEGRATIONS'))
    require(discovery=={'dhcp':('dhcp',),'mqtt':('mqtt',),'ssdp':('ssdp',),'zeroconf':('zeroconf','homekit')},'unexpected native discovery dependency mapping')
    mfa=ast.literal_eval(assignment(ast.parse(blobs['totp']),'REQUIREMENTS'))
    require(mfa==plan['totp_pins']==['pyotp==2.10.0','PyQRCode==1.2.1'],'unexpected default TOTP requirements')
    declared=plan['manifests'];seen=set();todo=list(roots);pins=set(mfa)
    while todo:
        domain=todo.pop()
        if domain in seen:continue
        require(re.fullmatch(r'[a-z][a-z0-9_]*',domain) and domain in declared,'unapproved native dependency domain')
        x=declared[domain];raw=pinned(root,'homeassistant/components/'+domain+'/manifest.json',x['blob']);actual=json.loads(raw)
        require(actual['domain']==domain,'native manifest domain mismatch')
        deps=actual.get('dependencies',[]);after=actual.get('after_dependencies',[]);reqs=actual.get('requirements',[])
        discovers=[dep for dep,keys in discovery.items() if any(k in actual for k in keys)]
        require(deps==x['dependencies'] and after==x['after_dependencies'] and reqs==x['requirements'] and discovers==x['discovery'],'native manifest plan mismatch')
        seen.add(domain);todo.extend(deps+after+discovers);pins.update(reqs)
    require(seen==set(declared) and len(seen)==116,'native bootstrap dependency closure mismatch')
    require(pins==set(plan['pins']) and len(pins)==len(plan['pins'])==23,'native bootstrap pin set mismatch')
    require(all(re.fullmatch(r'[A-Za-z0-9_.-]+==[A-Za-z0-9_.+-]+',p) for p in pins),'only exact ordinary PyPI pins admitted')
    return sorted(pins)


def missing_pins(pins,version=md.version):
    missing=[]
    for pin in pins:
        name,expected=pin.split('==',1)
        try:actual=version(name)
        except md.PackageNotFoundError:missing.append(pin);continue
        require(actual==expected,'unexpected already-installed package version')
    return missing


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('mode',choices=['prepare','verify']);p.add_argument('core',type=Path);p.add_argument('plan',type=Path);p.add_argument('missing',type=Path,nargs='?');a=p.parse_args()
    root=a.core.resolve();head=sp.check_output(['git','-C',str(root),'rev-parse','HEAD'],text=True,timeout=10).strip();tree=sp.check_output(['git','-C',str(root),'rev-parse','HEAD^{tree}'],text=True,timeout=10).strip()
    require(head==COMMIT and tree==TREE,'wrong Core source checkout')
    pins=source_plan(root,json.loads(a.plan.read_bytes()));missing=missing_pins(pins)
    if a.mode=='prepare':
        require(a.missing is not None,'missing fresh output path')
        with a.missing.open('x') as out:out.write(''.join(pin+'\n' for pin in missing))
    else:require(a.missing is None and not missing,'native UI bootstrap pins not installed')
    print('Exact native bootstrap package plan checked; static requirements and real default TOTP retained.')
