// P3 proofs for PR #41 (no database). Usage: node e2e-fixes.cjs <on|off> <width> [shotPrefix]
const { chromium } = require('/tmp/david-shot/node_modules/playwright-core');
(async () => {
  const [flag, width, shot] = process.argv.slice(2);
  const w = Number(width);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: w, height: w < 600 ? 844 : 800 }, deviceScaleFactor: w < 600 ? 2 : 1, isMobile: w < 600, hasTouch: w < 600 });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://localhost:3922/page-${flag}.html`);
  const out = { flag, width: w };
  const active = () => p.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName}:${(a.textContent || '').slice(0, 30)}` : null; });
  const box = async (loc) => { const r = await loc.boundingBox(); return r && { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
  // step label
  const stepRow = p.locator('#row-t1');
  const stepDel = stepRow.getByRole('button', { name: 'Delete', exact: true });
  await stepDel.click();
  out.stepQuestion = flag === 'on' ? await p.locator('#row-t1 [role=alert]').textContent() : null;
  if (flag === 'off') { out.offStepDeletes = await p.evaluate(() => window.__deletes); await b.close(); console.log(JSON.stringify(out)); return; }
  if (shot) await p.screenshot({ path: `${shot}-step-question.png` });
  await p.keyboard.press('Escape');
  // second-tap: Delete button stays at the same point while the question is open
  for (const [key, rowId] of [['item', 'row-i1'], ['task', 'row-a1'], ['step', 'row-t2']]) {
    const del = p.locator(`#${rowId}`).getByRole('button', { name: 'Delete', exact: true });
    await del.scrollIntoViewIfNeeded();
    const before = await box(del);
    await del.click();
    const after = await box(del);
    const cx = before.x + before.w / 2, cy = before.y + before.h / 2;
    const hit = await p.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? (e.textContent || '').trim().slice(0, 20) : null; }, [cx, cy]);
    const deletesBefore = await p.evaluate(() => window.__deletes);
    await p.touchscreen ? null : null;
    await p.mouse.click(cx, cy); // second tap at the same spot
    out[`${key}_deleteMoved`] = JSON.stringify(before) !== JSON.stringify(after);
    out[`${key}_elementAtSameSpot`] = hit;
    out[`${key}_deletesAfterSecondTap`] = (await p.evaluate(() => window.__deletes)) - deletesBefore;
    out[`${key}_questionStillOpen`] = await p.locator(`#${rowId} .safe-delete-confirm`).count();
    if (shot && key === 'task') await p.screenshot({ path: `${shot}-task-question-delete-in-place.png` });
    await p.keyboard.press('Escape');
    await p.locator(`#${rowId} .safe-delete-confirm`).waitFor({ state: 'detached', timeout: 3000 }).catch(async (e) => { console.error('STUCK', key, await active(), JSON.stringify(out)); throw e; });
  }
  // focus after delete: middle row -> next row; last row -> previous; only row -> heading
  async function doDelete(rowId) {
    const row = p.locator(`#${rowId}`);
    await row.getByRole('button', { name: 'Delete', exact: true }).click();
    await row.getByRole('button', { name: 'Yes, delete' }).click();
    await p.waitForSelector(`#${rowId}`, { state: 'detached' });
    await p.waitForTimeout(200);
    return active();
  }
  out.focusAfterDeleteMiddle_i2 = await doDelete('row-i2');            // next row is i3 -> its first control
  out.focusAfterDeleteLast_i3 = await doDelete('row-i3');              // previous row i1
  out.focusAfterDeleteOnly_i1 = await doDelete('row-i1');              // heading
  out.headingFocused = await p.evaluate(() => document.activeElement && document.activeElement.tagName);
  out.deletesTotal = await p.evaluate(() => window.__deletes);
  out.errors = errs;
  if (shot) { await p.evaluate(() => window.scrollTo(0, 0)); await p.screenshot({ path: `${shot}-after-delete-focus.png` }); }
  console.log(JSON.stringify(out));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
