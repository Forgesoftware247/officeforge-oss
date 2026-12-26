#!/usr/bin/env bash
# Bundle the harness with esbuild. usage: build.sh <out-dir>   (needs esbuild + playwright-core in /tmp/david-shot)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; APP="$(cd "$HERE/../../app-v1" && pwd)"; OUT="${1:?out dir}"
mkdir -p "$OUT"; export NODE_PATH="$APP/node_modules"; cp "${CSS:-/tmp/david-shot/ofd/app.css}" "$OUT/app.css"
for flag in on off; do
  val=$([ $flag = on ] && echo on || echo "")
  /tmp/david-shot/node_modules/.bin/esbuild "$HERE/entry.tsx" --bundle --outfile="$OUT/bundle-$flag.js" --jsx=automatic \
    --alias:@="$APP" --alias:next/navigation="$HERE/nav-stub.js" --define:process.env.NEXT_PUBLIC_OF_SAFE_DELETE="\"$val\"" \
    --define:process.env.NODE_ENV='"production"' --loader:.mjs=js --log-level=warning
  printf '<!doctype html><html lang="en" data-theme="navy" data-mode="light"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="app.css"></head><body><div id="root"></div><script src="bundle-%s.js"></script></body></html>' "$flag" > "$OUT/page-$flag.html"
done
