// P3 proof for PR #41 re-check: the refresh LEAVES the deleted row on screen ("Deleted."), the case
// that dropped focus to <body>. Serve the bundle built by build.sh on :3922. Usage: node e2e-stale.cjs <width> [shotPrefix]
const { chromium } = require('/tmp/david-shot/node_modules/playwright-core');
(async () => {
  const [width, shot] = process.argv.slice(2); const w = Number(width);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: w, height: w < 600 ? 844 : 800 }, deviceScaleFactor: w < 600 ? 2 : 1, isMobile: w < 600, hasTouch: w < 600 });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:3922/page-on.html?stale=1');
  const out = { width: w, results: [], errors: errs }; let fails = 0;
  async function del(rowId, expectInside, label) {
    const row = p.locator(`#${rowId}`);
    await row.getByRole('button', { name: 'Delete', exact: true }).click();
    await row.getByRole('button', { name: 'Yes, delete' }).click();
    await row.getByText(/deleted\./i).first().waitFor({ timeout: 3000 });      // the stale "Deleted." line
    const t0 = Date.now();
    await p.waitForFunction(([sel]) => { const a = document.activeElement; return a && a !== document.body; }, [expectInside], { timeout: 1500 }).catch(() => {});
    const ms = Date.now() - t0;
    const r = await p.evaluate(([sel]) => { const a = document.activeElement; return { tag: a ? a.tagName : null, text: a ? (a.textContent || '').trim().slice(0, 24) : null, inside: Boolean(a && a.closest && a.closest(sel)), rowStillListed: true }; }, [expectInside]);
    const ok = r.tag !== 'BODY' && r.inside;
    if (!ok) fails++;
    out.results.push({ label, expect: expectInside, got: r, settledMs: ms, ok });
  }
  await del('row-i2', '#row-i3', 'board item, middle row -> next row');
  await del('row-i3', '#row-i1', 'board item, last live row -> previous live row (skips the Deleted. row)');
  await del('row-i1', 'h2', 'board item, only live row -> heading');
  await del('row-a1', '#row-a2', 'activity, first row -> next row');
  await del('row-a2', 'h2', 'activity, only live row -> heading');
  await del('row-t1', '#row-t2', 'step, first row -> next row');
  if (shot) { await p.evaluate(() => document.activeElement && document.activeElement.scrollIntoView({ block: 'center' })); await p.screenshot({ path: `${shot}-stale-focus.png` }); }
  out.fails = fails; out.deletes = await p.evaluate(() => window.__deletes);
  console.log(JSON.stringify(out, null, 1)); await b.close(); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
