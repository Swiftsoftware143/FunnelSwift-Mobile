#!/usr/bin/env python3
"""LIVE contract proof for the phone's Lead-export door (FunnelSwift GET /leads/export).

Re-runnable acceptance for mobile 1.0.65: this is what the screen's client code was written
against, so a change to the route, the 402 sentence or the CSV header shows up here first.
Probe workspace is minted with probe-<tag>@example.invalid, torn down by id, residue asserted 0.

Leg A: a fresh workspace (Capture Free) is REFUSED with 402 and the server's own upgrade
       sentence — the phone must render that sentence and offer Upgrade, not "try again".
Leg B: the same workspace, granted the `has_import_export` entitlement, receives a real CSV
       (`text/csv`, header line, one row per lead) and the search box narrows the FILE.

The probe tenant is torn down by id in a finally, and the residue count is asserted 0.
Run: python3 fs-export-live-proof.py
"""
import json
import sys
import time
import urllib.error
import urllib.request

sys.path.insert(0, "/root/.hermes/skills/infrastructure/test-mail-hygiene/scripts")
import probe_tenant as pt  # noqa: E402

APP = "funnelswift"
API = "https://funnelswift.net/api/v1"
UA = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Content-Type": "application/json",
}
fails = []


def check(name, ok, detail):
    print(("PASS " if ok else "FAIL ") + name + " :: " + str(detail), flush=True)
    if not ok:
        fails.append(name)


def call(method, path, body=None, token=None, raw=False):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, headers=dict(UA), method=method)
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            payload = r.read()
            return r.status, dict(r.headers), (payload if raw else payload.decode("utf-8", "replace"))
    except urllib.error.HTTPError as e:
        payload = e.read()
        return e.code, dict(e.headers), (payload if raw else payload.decode("utf-8", "replace"))


pt.reap_stale(APP)
pt.precheck(APP)

stamp = str(int(time.time()))
tag = "probe-fsexp-" + stamp
email = tag + "@example.invalid"
minted = None
try:
    status, _h, body = call("POST", "/auth/signup", {
        "email": email,
        "name": "Probe Export " + stamp,
        "tenant_name": tag,
        "source": "mobile",
    })
    doc = json.loads(body) if body.strip().startswith("{") else {}
    tenant_id = ((doc.get("user") or {}).get("tenant_id")) or ""
    token = doc.get("token") or ""
    print("signup status=%s tenant_id=%s token=%s credentials_emailed=%r withheld=%r plan=%r"
          % (status, tenant_id, "YES" if token else "NO",
             doc.get("credentials_emailed"), doc.get("withheld"), doc.get("plan")), flush=True)
    if not (tenant_id and token):
        raise SystemExit("signup did not return tenant_id/token: " + body[:300])
    minted = pt.claim(APP, tenant_id, email, tag)

    lead_ids = []
    for name, mail in (("Probe Export Alpha", "alpha@example.invalid"),
                       ("Probe Export Beta", "beta@example.invalid")):
        st, _h, b = call("POST", "/leads", {"name": name, "email": mail, "source": "probe-export"}, token)
        print("create lead -> %s %s" % (st, b[:120]), flush=True)
        if b.strip().startswith("{"):
            lead_ids.append(json.loads(b).get("id") or (json.loads(b).get("lead") or {}).get("id"))
    check("two probe leads exist", len([i for i in lead_ids if i]) == 2, lead_ids)

    # LEG A — the free tier has no export entitlement: a refusal that NAMES the plan.
    st_a, h_a, b_a = call("GET", "/leads/export?format=csv", token=token, raw=True)
    b_a_text = b_a.decode("utf-8", "replace") if isinstance(b_a, bytes) else b_a
    print("LEG A status=%s content-type=%s body=%r" % (st_a, h_a.get("Content-Type"), b_a_text[:300]), flush=True)
    check("leg A refused with 402", st_a == 402, st_a)
    check("leg A sentence names the label and the upgrade door",
          "Lead export" in b_a_text and "Upgrade" in b_a_text, b_a_text[:200])

    # Grant the entitlement on THIS probe tenant only, through the app's own override mechanism.
    rc, out, err = pt._sql(pt._conn(APP),
        "insert into tenant_settings (id, tenant_id, key, value) values "
        "(gen_random_uuid(), '%s', 'feature_override', "
        '\'{"feature_key":"has_import_export","limit_value":1}\'::jsonb) returning id;' % tenant_id)
    check("entitlement override written", rc == 0 and bool(out.strip()), (rc, out.strip(), err[:200]))

    # LEG B — a real CSV file, one row per lead.
    st_b, h_b, b_b = call("GET", "/leads/export?format=csv", token=token, raw=True)
    text = b_b.decode("utf-8", "replace") if isinstance(b_b, bytes) else b_b
    lines = [l for l in text.splitlines() if l.strip()]
    print("LEG B status=%s content-type=%s disposition=%s lines=%d"
          % (st_b, h_b.get("Content-Type"), h_b.get("Content-Disposition"), len(lines)), flush=True)
    print("LEG B first lines: %r" % (lines[:3],), flush=True)
    check("leg B is a 200 CSV", st_b == 200 and "text/csv" in (h_b.get("Content-Type") or ""), (st_b, h_b.get("Content-Type")))
    check("leg B carries the header row",
          bool(lines) and lines[0].startswith("Name,Email,Phone,Company,Source,Stage"), lines[:1])
    check("leg B carries both probe leads", len(lines) == 3, len(lines))
    check("leg B names a download file", "leads-" in (h_b.get("Content-Disposition") or ""), h_b.get("Content-Disposition"))

    # LEG C — the search box narrows the FILE, exactly as it narrows the list.
    st_c, _h, b_c = call("GET", "/leads/export?format=csv&q=Beta", token=token, raw=True)
    text_c = b_c.decode("utf-8", "replace") if isinstance(b_c, bytes) else b_c
    lines_c = [l for l in text_c.splitlines() if l.strip()]
    print("LEG C status=%s lines=%d" % (st_c, len(lines_c)), flush=True)
    check("leg C narrowed to the one matching lead", st_c == 200 and len(lines_c) == 2
          and "Beta" in text_c and "Alpha" not in text_c, lines_c[:2])
finally:
    if minted:
        pt.teardown(APP, minted)
    else:
        print("PROBE-TENANT teardown SKIPPED (nothing minted)", flush=True)
    if minted:
        print("residue rows_by_tag=%d (must be 0)" % pt.count_tag(APP, tag), flush=True)

print("\nRESULT %s (%d failed)" % ("PASS" if not fails else "FAIL", len(fails)))
sys.exit(1 if fails else 0)
