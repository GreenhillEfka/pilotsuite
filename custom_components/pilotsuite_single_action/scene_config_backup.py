"""One bounded, verified local copy of scenes.yaml; never modifies the source."""
from dataclasses import dataclass
import os
import secrets
import stat

SCENE_FILE='scenes.yaml'
MAX_BYTES=4*1024*1024
_READ=os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK


@dataclass(frozen=True)
class Backup:
    status: str
    filename: str | None=None


def _fingerprint(info):
    return (info.st_dev,info.st_ino,info.st_size,info.st_mtime_ns,info.st_ctime_ns)


def _read(fd):
    with os.fdopen(os.dup(fd),'rb') as handle:
        return handle.read(MAX_BYTES+1)


def backup_existing_scenes(config_dir):
    """Call only from an already authorized native executor, before explicit save.

    A changing or unverifiable source never yields an accepted backup. The
    caller still has to recheck selected state, permission and the native editor
    revision immediately before saving; the backup is not a write grant.
    """
    try:
        folder=os.open(config_dir,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    except OSError:
        return Backup('unavailable')
    try:
        try:
            fd=os.open(SCENE_FILE,_READ,dir_fd=folder)
        except FileNotFoundError:
            return Backup('missing')
        except OSError:
            return Backup('unavailable')
        with os.fdopen(fd,'rb') as opened:
            info=os.fstat(opened.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_size>MAX_BYTES:
                return Backup('unavailable')
            original=opened.read(MAX_BYTES+1)
            if len(original)!=info.st_size or not _same(folder,info):
                return Backup('changed')
        name=SCENE_FILE+'.'+secrets.token_hex(12)+'.bak'
        try:
            dst=os.open(name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=folder)
        except OSError:
            return Backup('unavailable')
        verified=False
        try:
            with os.fdopen(dst,'wb') as copied:
                copied.write(original);copied.flush();os.fsync(copied.fileno())
            opened=os.open(name,_READ,dir_fd=folder)
            try:
                copied_info=os.fstat(opened)
                exact=stat.S_ISREG(copied_info.st_mode) and not copied_info.st_mode&0o077 and _read(opened)==original
            finally:
                os.close(opened)
            os.fsync(folder)
            verified=exact and _same(folder,info)
            return Backup('verified',name) if verified else Backup('changed')
        except OSError:
            return Backup('unavailable')
        finally:
            if not verified:
                try:
                    os.unlink(name,dir_fd=folder)
                except OSError:
                    pass
    except OSError:
        return Backup('unavailable')
    finally:
        os.close(folder)


def _same(folder,source):
    try:
        current=os.stat(SCENE_FILE,dir_fd=folder,follow_symlinks=False)
        return stat.S_ISREG(current.st_mode) and _fingerprint(current)==_fingerprint(source)
    except OSError:
        return False
