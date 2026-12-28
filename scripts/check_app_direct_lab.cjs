'use strict';
// Optional local inventory for test_app_direct_stock_cockpit_browser.cjs.
// Same trusted runner env. No HA or Playwright imports, installs, writes or listeners.
// node scripts/check_app_direct_lab.cjs [--mac-compat] [--min-temp-mib N] [--min-ram-mib N]
// Linux by default. Mac is a separate comparison. No successful run is implied.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {createRequire} = require('node:module');
const {spawnSync} = require('node:child_process');
const {parseArgs} = require('node:util');

// -S avoids executing site/.pth hooks. CPython 3.14 sets venv prefixes before site.
const probe = String.raw`
import importlib.metadata as md, json, os, pathlib, re, sys, sysconfig
paths = list({sysconfig.get_path(k) for k in ('purelib','platlib')})
def installed(name):
    found = list(md.distributions(name=name, path=paths))
    if len(found) != 1:
        return 'missing' if not found else 'duplicate'
    return found[0].version
def recorder():
    files = [pathlib.Path(p)/'homeassistant/components/recorder/manifest.json' for p in paths]
    try:
        reqs = json.loads(next(f for f in files if f.is_file()).read_text())['requirements']
        if not isinstance(reqs, list) or not reqs:
            return False
        for spec in reqs:
            m = re.fullmatch(r'([\w.-]+)(?:\[[\w,.-]+\])?==([\w.+-]+)', spec)
            if not m or installed(m[1]) != m[2]:
                return False
        return True
    except (OSError, StopIteration, ValueError, TypeError, KeyError):
        return False
v = sys.version_info
result = dict(python='.'.join(map(str,v[:3])) if v.releaselevel=='final' else 'preview',
              implementation=sys.implementation.name, platform=sys.platform,
              arch=os.uname().machine, bits=64 if sys.maxsize > 2**32 else 32,
              aiohttp=installed('aiohttp'))
if sys.argv[1]=='core':
    result.update(core=installed('homeassistant'), frontend=installed('home-assistant-frontend'),
                  recorder=recorder())
print(json.dumps(result))
`;

function inspectPython(exe, role) {
  if (!exe) throw Error('unset');
  if (!/^python(?:3(?:\.\d+)?)?$/.test(path.basename(exe))) throw Error('expected Python executable');
  const p = spawnSync(exe, ['-IBS','-c',probe,role], {
    cwd:path.resolve(__dirname,'..'), encoding:'utf8', timeout:5000, maxBuffer:4096, env:{PATH:process.env.PATH}
  });
  if (p.error || p.status !== 0) throw Error('interpreter or metadata probe failed'+code(p.error));
  try { return JSON.parse(p.stdout); } catch { throw Error('invalid probe output'); }
}

// The existing package metadata check is shared by the Chromium selection
// fixture. It does not import either module or require a WebKit installation.
// A supplied external resolver path must be the same installed dependency
// qualified by the common CI runner; metadata alone is not toolchain proof.
function resolvePinnedPlaywright(env, io=fs, resolve=(spec,from)=>from ? createRequire(from).resolve(spec) : require.resolve(spec)) {
  const read = file => JSON.parse(io.readFileSync(file,'utf8'));
  let entry, core;
  try { entry = resolve(env.PILOTSUITE_PLAYWRIGHT || env.PLAYWRIGHT || 'playwright'); }
  catch { return {problem:'playwright not resolved from runner'}; }
  try { core = resolve('playwright-core',entry); }
  catch { return {problem:'playwright-core not resolved from playwright'}; }
  for (const [file, name] of [[entry,'playwright'],[core,'playwright-core']]) {
    const pkg = read(path.join(path.dirname(file),'package.json'));
    if (pkg.name !== name || pkg.version !== '1.62.1' || path.basename(file) !== 'index.js')
      return {problem:name+' requires 1.62.1'};
  }
  return {entry,core,problem:null};
}

function browser(env, mac, darwin, io=fs, resolve=(spec,from)=>from ? createRequire(from).resolve(spec) : require.resolve(spec)) {
  const debug = env.PWDEBUG ?? env.npm_config_pwdebug ?? env.npm_package_config_pwdebug;
  if (debug && debug!=='0' && debug!=='false') return 'active PWDEBUG outside headless inventory';
  const read = file => JSON.parse(io.readFileSync(file,'utf8'));
  const dependency = resolvePinnedPlaywright(env,io,resolve);
  if (dependency.problem) return dependency.problem;
  const root = path.dirname(dependency.core);
  const rows = read(path.join(root,'browsers.json')).browsers.filter(b=>b.name==='webkit');
  const special = mac && darwin===23;
  if (rows.length!==1 || rows[0].revision!=='2336' || (special && rows[0].revisionOverrides?.['mac14-arm64']!=='2251'))
    return 'WebKit revision mismatch';
  // Playwright 1.62.1 uses a special WebKit directory for ubuntu20.04-x64.
  const overrides = Object.keys(rows[0].revisionOverrides ?? {}).filter(k=>k.endsWith('-x64'));
  if (!mac && !env.PILOTSUITE_WEBKIT_PATH && overrides.length) {
    const fields = {};
    for (const line of io.readFileSync('/etc/os-release','utf8').split('\n')) {
      const m = /^(id|version_id)=(.*)$/i.exec(line);
      if (m) fields[m[1].toLowerCase()] = m[2].trim().replace(/^"(.*)"$/,'$1');
    }
    const major = parseInt(fields.version_id,10), mint = fields.id==='linuxmint';
    const ubuntu = ['ubuntu','pop','neon','tuxedo'].includes(fields.id);
    if (overrides.some(k=>k!=='ubuntu20.04-x64') || !fields.id ||
        ((ubuntu || mint) && !Number.isFinite(major)) ||
        (ubuntu && major>=20 && major<22) || (mint && major<=20))
      return 'automatic WebKit revision unconfirmed, set PILOTSUITE_WEBKIT_PATH to webkit-2336/pw_run.sh';
  }
  const dir = special ? 'webkit_mac14_arm64_special-2251' : 'webkit-2336';
  const cache = mac ? path.join(os.homedir(),'Library/Caches') : env.XDG_CACHE_HOME || path.join(os.homedir(),'.cache');
  const base = env.PLAYWRIGHT_BROWSERS_PATH ?? env.npm_config_playwright_browsers_path ?? env.npm_package_config_playwright_browsers_path;
  const folder = base==='0' ? path.join(root,'.local-browsers') : base || path.join(cache,'ms-playwright');
  const exe = env.PILOTSUITE_WEBKIT_PATH ?? path.join(folder,dir,'pw_run.sh');
  if (!path.isAbsolute(exe) || !exe.endsWith('/'+dir+'/pw_run.sh') || env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE)
    return 'expected absolute '+dir+'/pw_run.sh without platform override';
  const home = path.dirname(exe);
  if (path.basename(io.realpathSync(home))!==dir || !io.statSync(path.join(home,'INSTALLATION_COMPLETE')).isFile())
    return 'WebKit directory or installation marker mismatch';
  const binaries = mac ? ['Playwright.app/Contents/MacOS/Playwright'] :
    ['minibrowser-wpe/MiniBrowser','minibrowser-wpe/bin/MiniBrowser'];
  for (const file of ['pw_run.sh', ...binaries]) {
    const p = path.join(home,file), s = io.statSync(p);
    if (!s.isFile() || !s.size || !io.realpathSync(p).startsWith(io.realpathSync(home)+'/'))
      return 'WebKit missing or foreign executable';
    io.accessSync(p,fs.constants.X_OK);
  }
  return null;
}

function code(e) { return /^E[A-Z0-9_]{1,24}$/.test(e?.code) ? ' '+e.code : ''; }
function space(dir, io=fs) {
  if (!path.isAbsolute(dir) || !io.statSync(dir).isDirectory()) throw Error();
  const {bavail,bsize,files,ffree} = io.statfsSync(dir);
  const result={bytes:bavail*bsize};
  if (files>0 && ffree===0) result.reason='temp out of inodes';
  try { io.accessSync(dir,fs.constants.W_OK | fs.constants.X_OK); }
  catch(e) { result.reason='temp not writable/searchable'+code(e); }
  return result;
}

function inspect(mac, {env=process.env, host=process, system=os, py=inspectPython, web=browser, disk=space, floors={}}={}) {
  const hold=[], mode=mac?'mac-arm64-compat-only':'linux-x64-exact';
  const platform=mac?'darwin':'linux', arch=mac?'arm64':'x64';
  const darwin=parseInt(system.release(),10);
  if (host.platform!==platform || host.arch!==arch || (mac && !(darwin>=23))) hold.push('expected '+mode+(mac?' (macOS 14+)':''));
  if (host.versions.node!=='24.24.0') hold.push('node expected 24.24.0 got '+host.versions.node);
  if ((env.PYTHONOPTIMIZE && env.PYTHONOPTIMIZE!=='0') || env.PYTHONHOME) hold.push('unsupported PYTHONOPTIMIZE/PYTHONHOME');
  const expected={implementation:'cpython', platform, arch:mac?'arm64':'x86_64', bits:64, python:mac?'3.14.9':'3.14.11'};
  for (const [key,role,pins] of [
    ['HA_PROTOCOL_PYTHON','core',{core:'2026.12.3',frontend:'20261125.7',aiohttp:'3.14.5',recorder:true}],
    ['PYTHON','app',{aiohttp:'3.13.5'}]
  ]) {
    try {
      const data=py(env[key],role);
      for (const [name,want] of Object.entries({...expected,...pins})) {
        const got=data[name];
        if (got!==want) {
          const actual=/^(?:\d+\.\d+\.\d+|\d+\.\d+|missing|duplicate|false|darwin|linux|arm64|x86_64|32)$/.test(String(got)) ? got : 'mismatch';
          hold.push(name==='recorder' ? key+' Recorder manifest or pinned dependencies unavailable' :
            key+' '+name+' expected '+want+' got '+actual);
        }
      }
    } catch(e) {
      const msg=/^(unset|expected Python executable|interpreter or metadata probe failed(?: E[A-Z0-9_]+)?|invalid probe output)$/.test(e.message);
      hold.push(key+' '+(msg?e.message:'unavailable'));
    }
  }
  try {
    const problem=web(env,mac,darwin);
    if (problem) hold.push(problem);
  } catch(e) { hold.push('Playwright/WebKit metadata or executable unavailable'+code(e)); }
  const freeMiB={};
  const temp=()=>{
    // POSIX tempfile prefers TEMP over TMP, Node prefers TMP over TEMP.
    const python=env.TMPDIR || env.TEMP || env.TMP || '/tmp';
    if (!path.isAbsolute(python)) throw Error();
    let minimum=Infinity;
    for (const dir of new Set([system.tmpdir(),path.resolve(python)])) {
      const {bytes,reason}=disk(dir);
      if (reason) hold.push(reason);
      minimum=Math.min(minimum,bytes);
    }
    return minimum;
  };
  for (const [name,read] of [['temp',temp],['ram',()=>host.availableMemory()]]) {
    try {
      const mib=Math.floor(read()/1048576);
      if (!Number.isSafeInteger(mib) || mib<0) throw Error();
      freeMiB[name]=mib;
      const min=floors[name] ?? '1'; // Exhaustion check only unless the operator specifies a budget.
      if (!/^[1-9]\d{0,8}$/.test(min)) hold.push('invalid '+name+' MiB floor');
      else if (mib<Number(min)) hold.push(name+' below '+min+' MiB');
    } catch(e) { hold.push(name+' unavailable or inaccessible'+code(e)); }
  }
  return {mode,status:hold.length?'HOLD':'INVENTORY_ONLY',freeMiB,hold};
}

if (require.main===module) {
  const {values}=parseArgs({options:{'mac-compat':{type:'boolean'},'min-temp-mib':{type:'string'},'min-ram-mib':{type:'string'}}});
  const result=inspect(values['mac-compat']===true,{floors:{temp:values['min-temp-mib'],ram:values['min-ram-mib']}});
  console.log(JSON.stringify(result));
  if (result.hold.length) process.exitCode=1;
}
module.exports={inspect,browser,space,probe,resolvePinnedPlaywright};
