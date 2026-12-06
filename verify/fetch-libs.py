#!/usr/bin/env python3
"""Download Debian bookworm debs for the Chromium runtime libs missing in this image,
and extract them into a local prefix (no root needed)."""
import gzip
import os
import re
import subprocess
import sys
import urllib.request

BASE = "https://deb.debian.org/debian/"
ARCH = os.environ.get("DEB_ARCH", "amd64")
VERIFY = "/workspace/verify"
INDEX = os.path.join(VERIFY, f"Packages-{ARCH}.gz")
DEB_DIR = os.path.join(VERIFY, f"debs-{ARCH}")
LIB_PREFIX = os.path.join(VERIFY, f"chromelibs-{ARCH}")
os.makedirs(DEB_DIR, exist_ok=True)
os.makedirs(LIB_PREFIX, exist_ok=True)

SEEDS = [
    "libxcomposite1", "libxdamage1", "libxfixes3", "libxrandr2",
    "libasound2", "libatk1.0-0", "libatk-bridge2.0-0", "libatspi2.0-0",
    "libcups2", "libdbus-1-3", "libgbm1", "libnspr4", "libnss3",
    "libxkbcommon0",
]
# 系统镜像已提供的基础运行时，避免用仓库版本覆盖加载器/libc。
DENY = {
    "libc6", "libgcc-s1", "libstdc++6", "zlib1g", "liblzma5", "libzstd1",
    "libbz2-1.0", "libsystemd0", "libselinux1", "libsepol2", "libpcre2-8-0",
    "libffi8", "libgcrypt20", "libgpg-error0", "libexpat1",
}

def parse_index(path):
    pkgs = {}
    with gzip.open(path, "rt", encoding="utf-8", errors="replace") as fh:
        stanza = []
        for line in fh:
            if line.strip() == "":
                if stanza:
                    rec = {}
                    for field_line in stanza:
                        m = re.match(r"^([A-Za-z0-9-]+): (.*)$", field_line, re.S)
                        if m:
                            rec[m.group(1)] = m.group(2).strip()
                    if "Package" in rec:
                        pkgs[rec["Package"]] = rec
                    stanza = []
            else:
                stanza.append(line.rstrip("\n"))
    return pkgs

def first_dep_list(dep_field):
    names = []
    for clause in dep_field.split(","):
        clause = clause.strip()
        if not clause:
            continue
        # 取替代依赖中的第一个
        first_alt = clause.split("|")[0].strip()
        name = re.split(r"[\s(]", first_alt, 1)[0]
        if name and re.match(r"^[A-Za-z0-9+.-]+$", name):
            names.append(name)
    return names

pkgs = parse_index(INDEX)
print(f"index packages: {len(pkgs)}")

closure = set()
stack = list(SEEDS)
missing_index = []
while stack:
    name = stack.pop()
    if name in closure or name in DENY:
        continue
    rec = pkgs.get(name)
    if not rec:
        missing_index.append(name)
        continue
    closure.add(name)
    for dep in first_dep_list(rec.get("Depends", "")):
        if dep not in closure and dep not in DENY:
            stack.append(dep)

print("closure:", sorted(closure))
if missing_index:
    print("WARNING not in index:", missing_index)

for name in sorted(closure):
    rec = pkgs[name]
    filename = rec["Filename"]
    local_deb = os.path.join(DEB_DIR, os.path.basename(filename))
    if not os.path.exists(local_deb):
        url = BASE + filename
        print("download", name, filename)
        urllib.request.urlretrieve(url, local_deb)
    subprocess.run(["dpkg-deb", "-x", local_deb, LIB_PREFIX], check=True)

print("extracted into", LIB_PREFIX)
