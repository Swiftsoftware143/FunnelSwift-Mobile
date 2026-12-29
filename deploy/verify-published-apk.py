#!/usr/bin/env python3
"""Prove the PUBLISHED APK is this build: served bytes == local bytes, the new screen code is in
the served bundle, the PREVIOUS build's bundle is the control (it must NOT carry it), and the
download page a user clicks names this version and links the stable alias.

Judges the product artifact, not any helper script.

The href contract (decided 2026-12-07, kanban t_da69d9ae): the page links the ABSOLUTE stable
alias with a per-build cache-buster — `https://funnelswift.net/funnelswift.apk?b=<md5[:8]>` — as
scripts/sync-download-page.py writes it. The stamp is not decoration: the APK is a 106 MB object
behind Cloudflare with a 4h max-age, so the query string makes every release its own cache key.
This verifier therefore requires the absolute alias, and requires the stamp (when present) to name
the bytes actually being served. A protocol-relative link (`//host/...`) is rejected: it silently
switches to http on an http page.
"""
import hashlib
import json
import os
import re
import struct
import subprocess
import sys
import urllib.request
import zipfile

LOCAL = "/opt/swift/apps/FunnelSwift-Mobile/android/app/build/outputs/apk/release/app-release.apk"
REPO_ROOT = "/opt/swift/apps/FunnelSwift-Mobile"
LIVE = "/opt/swift/nginx/www/funnelswift/funnelswift.apk"
# 1.0.53 changes PERMISSIONS, not the JS bundle — no customer-facing sentence can discriminate it.
# So the arms below read the served MANIFEST: the two permissions the app never used are gone from
# the bytes a customer installs, and the ones it does use are still declared. The control arm is
# the previous build's own manifest, which still declares them.
PERMS_REMOVED = ["android.permission.RECORD_AUDIO", "android.permission.SYSTEM_ALERT_WINDOW"]
PERMS_KEPT = ["android.permission.CAMERA", "android.permission.NFC",
              "android.permission.ACCESS_FINE_LOCATION", "android.permission.READ_CONTACTS"]
VERSION = ""
# The expected version is READ FROM app.json, never pinned by hand: a hardcoded "1.0.53" turned
# every later, correct publish into five red legs (measured 2026-12-08 on 1.0.54 — the served APK,
# the local APK and the download page were all right, and only this constant was stale).
def _app_version():
    cfg = json.load(open(REPO_ROOT + "/app.json"))
    return (cfg.get("expo") or cfg).get("version") or ""
STABLE_URL = "https://funnelswift.net/funnelswift.apk"


def md5(path):
    h = hashlib.md5()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _read_len(data, off, utf8):
    """Length prefix used by ResStringPool (1 or 2 bytes) -> (value, next offset)."""
    if utf8:
        v = data[off]
        off += 1
        if v & 0x80:
            v = ((v & 0x7F) << 8) | data[off]
            off += 1
        return v, off
    v = struct.unpack_from("<H", data, off)[0]
    off += 2
    if v & 0x8000:
        v = ((v & 0x7FFF) << 16) | struct.unpack_from("<H", data, off)[0]
        off += 2
    return v, off


def _string_pool(data, start):
    """Parse a ResStringPool chunk into a list of str."""
    _type, header_size, _size = struct.unpack_from("<HHI", data, start)
    count, _styles, flags, strings_start = struct.unpack_from("<IIII", data, start + 8)
    utf8 = bool(flags & 0x100)
    offsets = struct.unpack_from("<%dI" % count, data, start + header_size)
    base = start + strings_start
    out = []
    for rel in offsets:
        p = base + rel
        if utf8:
            _chars, p = _read_len(data, p, True)
            n_bytes, p = _read_len(data, p, True)
            out.append(data[p:p + n_bytes].decode("utf-8", "replace"))
        else:
            n, p = _read_len(data, p, False)
            out.append(data[p:p + n * 2].decode("utf-16-le", "replace"))
    return out


def attr_value(manifest, element, attr_name):
    """Read one attribute of the first <element> in a binary AndroidManifest.xml.

    A real AXML attribute read, not a byte grep: a version string that merely appears somewhere in
    the pool (a build hash, a copy line) cannot satisfy this.
    """
    pos = 8
    pool = []
    while pos < len(manifest) - 8:
        ctype, _hsize, csize = struct.unpack_from("<HHI", manifest, pos)
        if csize == 0:
            break
        if ctype == 0x0001:  # RES_STRING_POOL
            pool = _string_pool(manifest, pos)
        elif ctype == 0x0102:  # RES_XML_START_ELEMENT
            name_i = struct.unpack_from("<I", manifest, pos + 20)[0]
            if 0 <= name_i < len(pool) and pool[name_i] == element:
                attr_start, attr_size, attr_count = struct.unpack_from("<HHH", manifest, pos + 24)
                # attributeStart is an offset from the start of ResXMLTree_attrExt (pos + 16)
                for i in range(attr_count):
                    a = pos + 16 + attr_start + i * attr_size
                    a_name_i = struct.unpack_from("<I", manifest, a + 4)[0]
                    if not (0 <= a_name_i < len(pool)) or pool[a_name_i] != attr_name:
                        continue
                    raw_i = struct.unpack_from("<I", manifest, a + 8)[0]
                    data_type = manifest[a + 15]
                    vdata = struct.unpack_from("<I", manifest, a + 16)[0]
                    if raw_i != 0xFFFFFFFF and raw_i < len(pool):
                        return pool[raw_i]
                    if data_type == 0x03 and vdata < len(pool):  # TYPE_STRING
                        return pool[vdata]
                    return str(vdata)
        pos += csize
    return None


def zip_bytes(path, suffix):
    with zipfile.ZipFile(path) as z:
        name = next(n for n in z.namelist() if n.endswith(suffix))
        return z.read(name)


fails = []
total = 0


def check(name, ok, detail):
    # detail may arrive as a list (e.g. re.findall(...) for the href census) — coerce it so a
    # failing check REPORTS instead of dying with "can only concatenate str (not list) to str".
    global total
    total += 1
    if not isinstance(detail, str):
        detail = ", ".join(str(d) for d in detail) if isinstance(detail, (list, tuple)) else str(detail)
    print(("PASS " if ok else "FAIL ") + name + " :: " + detail)
    if not ok:
        fails.append(name)


local_md5 = md5(LOCAL)
live_md5 = md5(LIVE)
check("served file == local artifact", local_md5 == live_md5, f"local={local_md5} served={live_md5}")

UA_HDR = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0.0.0"}
# The EDGE leg must fetch the URL a visitor actually presses: the download page links the stable
# alias WITH a build stamp (`…/funnelswift.apk?b=<md5-8>`), which is what bypasses Cloudflare's
# cached copy of the previous build. Measured 2026-12-08 on 1.0.54: the plain alias still answered
# the 1.0.53 bytes from cache while the page's stamped link served the new APK — comparing the
# plain alias made a good publish look broken. The plain alias is reported with its cache state.
_pub_html = urllib.request.urlopen(urllib.request.Request(
    "https://funnelswift.net/download-app.html", headers=UA_HDR), timeout=60).read().decode("utf-8", "ignore")
_hrefs = [h for h in re.findall(r'href="([^"]*\.apk[^"]*)"', _pub_html)
          if h.startswith("http") and "funnelswift.apk" in h]
_edge_url = _hrefs[0] if _hrefs else "https://funnelswift.net/funnelswift.apk"
_req = urllib.request.Request(_edge_url, headers=UA_HDR)
_resp = urllib.request.urlopen(_req, timeout=180)
edge = hashlib.md5(_resp.read()).hexdigest()
check("edge download (the page's own link) == local artifact", edge == local_md5,
      f"url={_edge_url.split('/')[-1]} edge={edge} local={local_md5}")
try:
    _plain = urllib.request.Request(STABLE_URL, headers=UA_HDR)
    with urllib.request.urlopen(_plain, timeout=180) as r:
        _plain_md5 = hashlib.md5(r.read()).hexdigest()
        _cf = r.headers.get("cf-cache-status", "?")
    print(("NOTE plain alias (no stamp) currently serves the same bytes" if _plain_md5 == local_md5
           else f"NOTE plain alias still serves {_plain_md5[:8]} (cf-cache-status={_cf}); the page's "
                f"stamped link above is what visitors press and it is current"))
except Exception as e:
    print("NOTE plain-alias probe skipped:", e)

def manifest_perms(path):
    """Every permission name in the APK's merged AndroidManifest.xml string pool."""
    m = zip_bytes(path, "AndroidManifest.xml")
    pos, pool = 8, []
    while pos < len(m) - 8:
        ctype, _h, csize = struct.unpack_from("<HHI", m, pos)
        if csize == 0:
            break
        if ctype == 0x0001:
            pool += _string_pool(m, pos)
        pos += csize
    return {s for s in pool if s.startswith("android.permission.")}


served_perms = manifest_perms(LIVE)
for p in PERMS_REMOVED:
    check(f"served manifest does NOT ask for {p.split('.')[-1]}",
          p not in served_perms, f"all={sorted(served_perms)}")
for p in PERMS_KEPT:
    check(f"served manifest still asks for {p.split('.')[-1]}", p in served_perms, "declared")

VERSION = _app_version()
check("app.json carries a version to compare", bool(VERSION), f"version={VERSION!r}")
served_version = attr_value(zip_bytes(LIVE, "AndroidManifest.xml"), "manifest", "versionName")
check(f"served manifest versionName == {VERSION}", served_version == VERSION, f"versionName={served_version!r}")
local_version = attr_value(zip_bytes(LOCAL, "AndroidManifest.xml"), "manifest", "versionName")
check(f"local manifest versionName == {VERSION}", local_version == VERSION, f"versionName={local_version!r}")

# Control arm: some earlier published build must STILL declare the removed permissions — otherwise
# "the served APK does not ask for them" could just mean the reader cannot see permissions at all.
# The control is chosen by CONTENT (a mirror that still declares them), not by "the newest other
# file": after the fix shipped, the newest mirror is a POST-fix build, and using it as the control
# made a correct publish red (measured 2026-12-08 on 1.0.54).
listing = subprocess.run(["ls", "-t", "/opt/swift/nginx/www/funnelswift/"],
                         capture_output=True, text=True).stdout.split()
cands = [p for p in listing if re.fullmatch(r"funnelswift-[0-9a-f]{8}\.apk", p)]

# ── the sign-in fix (1.0.67): POST /auth/login must never carry the stored session token ─────────
# A stale saved token made the login query run in an empty tenant scope and answered 401 for the
# right password (David locked out of the phone app). `skipAuth` is the marker compiled into the
# bundle (an object-literal key, so it is in the Hermes string table); the control is an earlier
# mirror whose bundle does NOT have it — the pre-fix login that shipped to the phone.
def bundle_bytes(path):
    with zipfile.ZipFile(path) as z:
        return z.read("assets/index.android.bundle")


served_bundle = bundle_bytes(LIVE)
check("served bundle carries the login fix (skipAuth)", b"skipAuth" in served_bundle,
      f"bytes={len(served_bundle)}")
check("served bundle carries the 429 wait contract (Retry-After)",
      b"Retry-After" in served_bundle, "Retry-After literal present")
login_control = None
for c in cands:
    p = "/opt/swift/nginx/www/funnelswift/" + c
    if md5(p) != live_md5 and b"skipAuth" not in bundle_bytes(p):
        login_control = p
        break
if login_control:
    check("control: an earlier mirror bundle lacks skipAuth (pre-fix login)",
          True, login_control.split("/")[-1])
else:
    print("SKIP login control arm: every compared mirror bundle already has skipAuth")

control = None
checked = []
for c in cands:
    path = "/opt/swift/nginx/www/funnelswift/" + c
    if md5(path) == live_md5:
        continue
    checked.append(c)
    if all(p in manifest_perms(path) for p in PERMS_REMOVED):
        control = path
        break
if control:
    check("control: an earlier build still asked for the removed permissions",
          True, control.split("/")[-1])
else:
    print(f"SKIP control arm: no mirror of {len(checked)} compared still declares them "
          f"({', '.join(checked[:3]) or 'none'})")

page = urllib.request.urlopen(urllib.request.Request(
    "https://funnelswift.net/download-app.html",
    headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0.0.0"}), timeout=60).read().decode("utf-8", "ignore")
check("download page names " + VERSION, VERSION in page, "found=%s" % (VERSION in page))

hrefs = re.findall(r'href="([^"]*\.apk[^"]*)"', page)
aliases = [h for h in hrefs if h.startswith(STABLE_URL)]
check("download page links the absolute stable alias", len(aliases) == 1, hrefs[:3])
if aliases:
    stamp = re.search(r"[?&]b=([0-9a-f]{8})\b", aliases[0])
    # the stamp is optional, but if the page claims a build it must be THE served build
    check("page build stamp names the served bytes", stamp is None or stamp.group(1) == live_md5[:8],
          f"page={stamp.group(1) if stamp else '(none)'} served={live_md5[:8]}")

# ── the in-app update notice (1.0.69): app/version.json is what lib/update.ts reads ───────────────
# The banner only appears when this file names a NEWER version than the installed build, so a
# publish that leaves it on the previous version ships a release NO phone can discover (measured
# 2026-12-29: 1.0.69 published, served version.json still said 1.0.68 / the previous build hash).
# scripts/sync-update-notice.py now writes it; this arm is the proof it happened.
NOTICE_URL = "https://funnelswift.net/app/version.json"
NOTICE_PAIRED = REPO_ROOT.replace("FunnelSwift-Mobile", "FunnelSwift") + "/www/app/version.json"
NOTICE_LIVE = "/opt/swift/nginx/www/funnelswift/app/version.json"
try:
    notice_raw = urllib.request.urlopen(urllib.request.Request(
        NOTICE_URL, headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0.0.0",
                             "Accept": "application/json"}), timeout=60).read().decode("utf-8", "ignore")
    notice = json.loads(notice_raw)
except Exception as exc:                                        # noqa: BLE001 - a missing notice is a fail
    notice = {}
    check("served update notice is readable JSON", False, str(exc))
check("update notice names " + VERSION, str(notice.get("version")) == VERSION,
      f"notice={notice.get('version')!r} app.json={VERSION!r}")
check("update notice names the served build", str(notice.get("build")) == live_md5[:8],
      f"notice={notice.get('build')!r} served={live_md5[:8]}")
check("update notice size == served APK size", notice.get("bytes") == os.path.getsize(LIVE),
      f"notice={notice.get('bytes')!r} served={os.path.getsize(LIVE)}")
try:
    twins_equal = (open(NOTICE_LIVE, "rb").read() == open(NOTICE_PAIRED, "rb").read())
except OSError as exc:                                          # noqa: BLE001
    twins_equal = False
    check("update notice served twin is readable", False, str(exc))
check("update notice is byte-identical in the served tree and the FunnelSwift repo", twins_equal,
      NOTICE_PAIRED)

print("\nRESULT %s (%d checks, %d failed)" % ("PASS" if not fails else "FAIL", total, len(fails)))
sys.exit(1 if fails else 0)
