import os
import re
import subprocess as sp

def isolated():
    assert hasattr(os,"geteuid") and os.geteuid()!=0
    links=sp.check_output(["/usr/sbin/ip","-o","link","show"],text=True,timeout=10).splitlines()
    assert len(links)==1 and re.match(r"^\d+: lo:",links[0]),"isolated loopback only"
    for family in ("-4","-6"):
        assert not sp.check_output(["/usr/sbin/ip",family,"route","show","default"],
                                   text=True,timeout=10).strip()
