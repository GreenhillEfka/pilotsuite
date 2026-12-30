"""Static source guard for PilotSuite's presently reviewed host boundary.

This does not interrogate a live Supervisor, compile AppArmor policy, assert
that the host supports it, or fabricate an installed security rating. A
future accepted custom profile needs the independent documented runtime proof
before intentionally changing this guard.
"""
from pathlib import Path
import yaml

ROOT=Path(__file__).resolve().parents[1]
REQUIRED={"apparmor":True,"ingress":True,"ingress_port":8099,"panel_admin":True,
          "homeassistant_api":True,"hassio_api":False,"auth_api":False,"tmpfs":True}
DISABLED=("host_network","host_pid","host_ipc","host_uts","host_dbus","full_access",
          "docker_api","kernel_modules","realtime","usb","uart","gpio","video",
          "audio","devicetree","journald")
EMPTY=("devices","privileged","map","ports")


def issues(config,*,profile_present):
    if not isinstance(config,dict):return ["invalid app manifest"]
    result=[]
    for key,expected in REQUIRED.items():
        value=config.get(key)
        if type(value) is not type(expected) or value!=expected:
            result.append(f"unexpected {key}")
    for key in DISABLED:
        if key in config and config[key] is not False:
            result.append(f"unreviewed {key}")
    for key in EMPTY:
        if key in config and config[key] not in ([],{}):
            result.append(f"unreviewed {key}")
    for key in ("supervisor_api_tcp","homeassistant_api_proxy"):
        if config.get(key,True) is not True:result.append(f"unreviewed {key} transport change")
    if config.get("hassio_role","default")!="default":
        result.append("unreviewed Supervisor API role")
    if profile_present:
        result.append("custom apparmor.txt requires independent compile and runtime confinement proof")
    return result


def main():
    directory=ROOT/"pilotsuite"
    profile=directory/"apparmor.txt"
    errors=issues(yaml.safe_load((directory/"config.yaml").read_text(encoding="utf-8")),
                  profile_present=profile.exists() or profile.is_symlink())
    if errors:raise SystemExit("Host security source guard failed: "+"; ".join(errors))
    print("Host security source boundary: default AppArmor requested, admin Ingress, Core App API enabled, Supervisor management and authentication APIs disabled, no extra host capability/mount/port or Supervisor management role; no custom profile shipped.")
    print("No installed confinement/security rating verified.")


if __name__=="__main__":main()
