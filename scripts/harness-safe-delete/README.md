# Safe-delete harness (no database, no server)

Renders the real `BoardItemMove`, `ActivityEditControl` and the step `StepOrderControl` in stateful lists (a refresh removes the row after a successful DELETE) with a stubbed `fetch` that only counts DELETE calls. Bundle `entry.tsx` with esbuild (nodePaths app-v1/node_modules, alias next/navigation to nav-stub.js, define `process.env.NEXT_PUBLIC_OF_SAFE_DELETE` as "on" or ""), serve it, then run `node e2e-fixes.cjs on 390 out-prefix` (or `1280`, or `off`). Edit the playwright-core require path at the top.

It checks: the Delete button does not move when the question opens, a second tap on Delete deletes nothing (it only focuses "Keep it"), focus lands on the next row, then the previous row, then the heading above the list after a delete, and the step question reads "Step N: channel".

## Stale-row case (re-check P3)
`./build.sh <out-dir>` bundles both flag variants (needs esbuild in /tmp/david-shot). Serve `<out-dir>` on :3922, then `node e2e-stale.cjs 390` (or 1280). `?stale=1` makes `router.refresh()` leave the deleted row listed as "Deleted.", as the live pages often do; the script checks that focus lands on the next live row, else the previous live row, else the heading, and never on `<body>`.
