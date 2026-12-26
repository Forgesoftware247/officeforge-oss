#!/usr/bin/env python3
"""Deploy officeforge/app-v1 to the Vercel project `officeforge-demo` via the MCP wrapper CLI.

Same upload-then-reference pattern as Field Oak's deploy script (single CLI
argument capped at ~128KB). Usage:
    python3 scripts/deploy_via_mcp.py [--target production|preview] [--dry-run]
Prints the create_deployment result JSON (deployment id + url are in it).
Project must exist first (create via the `create_project` MCP tool).
"""
import base64, hashlib, json, os, subprocess, sys

APP = os.path.join(os.path.dirname(__file__), "..", "app-v1")
VERCEL = "/opt/hatch/bin/vercel"
SKIP_DIRS = {"node_modules", ".next", "storage", ".git"}
SKIP_FILES = {".env.local", "tsconfig.tsbuildinfo"}
target = "production"
dry = "--dry-run" in sys.argv
for a in sys.argv[1:]:
    if a.startswith("--target="):
        target = a.split("=", 1)[1]


def call_tool(name, args):
    p = subprocess.run([VERCEL, "call-tool", "--name", name,
                        "--arguments-json", json.dumps(args)],
                       capture_output=True, text=True, timeout=600)
    out = p.stdout.strip()
    try:
        d = json.loads(out)
    except Exception:
        raise SystemExit(f"{name}: unparseable response: {out[:500]} stderr={p.stderr[:300]}")
    if not d.get("ok"):
        raise SystemExit(f"{name} failed: {out[:800]}")
    # The MCP wrapper reports ok:true even when the inner tool errored.
    if isinstance(d.get("result"), dict) and d["result"].get("isError"):
        raise SystemExit(f"{name} failed: {out[:800]}")
    return d


files = []
for root, dirs, names in os.walk(APP):
    dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
    for n in sorted(names):
        if n in SKIP_FILES:
            continue
        p = os.path.join(root, n)
        files.append((os.path.relpath(p, APP), p))
print(f"{len(files)} files to deploy (target={target})", file=sys.stderr)

refs = []
MAX_ARG = 120000
for rel, p in files:
    raw = open(p, "rb").read()
    sha = hashlib.sha1(raw).hexdigest()
    arg_len = len(json.dumps({"contentLength": len(raw),
                              "requestBody": base64.b64encode(raw).decode(),
                              "xVercelDigest": sha}))
    if arg_len > MAX_ARG:
        raise SystemExit(f"deploy blocked: {rel} inlines to {arg_len} bytes, over the {MAX_ARG} argv cap — split the file or shrink it")
    if not dry:
        call_tool("upload_file", {
            "contentLength": len(raw),
            "requestBody": base64.b64encode(raw).decode(),
            "xVercelDigest": sha,
        })
    refs.append({"file": rel, "sha": sha, "size": len(raw)})
    print(f"uploaded {rel} ({len(raw)} bytes)", file=sys.stderr)

if dry:
    print(json.dumps({"files": refs}, indent=1))
    raise SystemExit(0)

deploy_args = {"requestBody": {
    "name": "officeforge-demo", "project": "officeforge-demo",
    "target": target, "files": refs}}
if "--skip-auto-detect" in sys.argv:
    # First deployment to a never-deployed project: Vercel requires
    # projectSettings unless auto-detection confirmation is skipped.
    deploy_args["skipAutoDetectionConfirmation"] = "1"
res = call_tool("create_deployment", deploy_args)
print(json.dumps(res, indent=1))
