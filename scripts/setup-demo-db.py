#!/usr/bin/env python3
"""Oak Office demo DB setup (transient credential use, nothing printed).

Reads Field Oak's Neon DATABASE_URL via the Vercel MCP (decrypt), derives an
`officeforge` database URL on the same Neon server (separate database, no new
account, no spend), creates that database, and sets officeforge-demo's env
vars (DATABASE_URL + OFFICE_DEMO_PASSWORD). Prints statuses only — never
values.
"""
import json, os, subprocess, sys, urllib.parse

VERCEL = "/opt/hatch/bin/vercel"


def call_tool(name, args):
    p = subprocess.run([VERCEL, "call-tool", "--name", name,
                        "--arguments-json", json.dumps(args)],
                       capture_output=True, text=True, timeout=300)
    d = json.loads(p.stdout.strip())
    return d


def get_env_text(d):
    try:
        return d["result"]["content"][0]["text"]
    except Exception:
        return ""


# 1. Decrypted envs for fieldforge-demo (values stay in memory only).
d = call_tool("filter_project_envs", {"idOrName": "fieldforge-demo", "decrypt": "true"})
inner = json.loads(get_env_text(d))
envs = inner.get("result", {}).get("envs", [])
db_url = None
for e in envs:
    if e.get("key") == "DATABASE_URL" and e.get("value"):
        db_url = e["value"]
        break
if not db_url:
    print("STEP1 FAILED: DATABASE_URL not found among decrypted envs")
    sys.exit(1)
print("STEP1 ok: DATABASE_URL found")

# 2. Derive officeforge URL (same server/creds, different database name).
u = urllib.parse.urlparse(db_url)
path = u.path.lstrip("/")
if path != "neondb":
    print(f"STEP2 note: unexpected db path {path!r}; replacing with officeforge")
new_url = urllib.parse.urlunparse(u._replace(path="/officeforge"))
print("STEP2 ok: officeforge URL derived")

# 3. CREATE DATABASE officeforge via the existing connection.
p = subprocess.run(["psql", db_url, "-tc", "SELECT 1 FROM pg_database WHERE datname='officeforge';"],
                   capture_output=True, text=True, timeout=120)
exists = (p.stdout or "").strip() == "1"
if not exists:
    p2 = subprocess.run(["psql", db_url, "-c", "CREATE DATABASE officeforge;"],
                        capture_output=True, text=True, timeout=120)
    if p2.returncode != 0:
        print("STEP3 FAILED: CREATE DATABASE failed")
        print("STDERR:", (p2.stderr or "")[:300])
        sys.exit(1)
    print("STEP3 ok: database officeforge created")
else:
    print("STEP3 ok: database officeforge already exists")

# 4. Verify connectivity to the new database.
p3 = subprocess.run(["psql", new_url, "-tc", "SELECT 1;"],
                    capture_output=True, text=True, timeout=120)
if p3.returncode != 0 or (p3.stdout or "").strip() != "1":
    print("STEP4 FAILED: cannot connect to officeforge database")
    sys.exit(1)
print("STEP4 ok: officeforge database reachable")

# 5. Set officeforge-demo env vars (values passed transiently, never printed).
# The passcode must come from the environment — never a value committed here.
pw = os.environ.get("OFFICE_DEMO_PASSWORD")
if not pw:
    print("STEP5 FAILED: set OFFICE_DEMO_PASSWORD in the environment; refusing to use a hardcoded value")
    sys.exit(1)
for key, val, typ in (("DATABASE_URL", new_url, "sensitive"),
                      ("OFFICE_DEMO_PASSWORD", pw, "sensitive")):
    r = call_tool("create_project_env", {
        "idOrName": "officeforge-demo",
        "requestBody": {"key": key, "value": val, "type": typ,
                        "target": ["production", "preview"]}})
    if not r.get("ok"):
        print(f"STEP5 FAILED: could not set {key}")
        sys.exit(1)
    print(f"STEP5 ok: {key} set on officeforge-demo")
print("ALL DONE")
