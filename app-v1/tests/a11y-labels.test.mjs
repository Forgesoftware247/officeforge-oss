// Regression guard for the accessibility pass: every form control in the
// shared components has an accessible name. A placeholder is not a label
// (screen readers and axe treat it as missing), so each control needs an
// aria-label, aria-labelledby, or a wrapping <label>. Checkboxes count as
// labeled only when the previous line opens a <label>.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const FILES = [
  ...readdirSync(join(ROOT, 'components')).filter((f) => f.endsWith('.tsx')).map((f) => join(ROOT, 'components', f)),
  join(ROOT, 'app', 'unlock', 'page.tsx'),
];

test('every input, select, and textarea has an accessible name', () => {
  const missing = [];
  for (const file of FILES) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/<(input|select|textarea)\b/.test(line)) return;
      if (/type="hidden"/.test(line)) return;
      if (/aria-label(ledby)?=/.test(line)) return;
      const prev = lines[i - 1] ?? '';
      if (/<label\b/.test(line) || (/<label\b/.test(prev) && !/<\/label>/.test(prev))) return;
      missing.push(`${file.replace(ROOT, '')}:${i + 1}`);
    });
  }
  assert.deepEqual(missing, [], `unlabeled controls:\n${missing.join('\n')}`);
});

test('nav marks the current page for screen readers', () => {
  const nav = readFileSync(join(ROOT, 'components', 'AppNav.tsx'), 'utf8');
  assert.match(nav, /aria-current=\{active \? 'page' : undefined\}/);
  assert.match(nav, /href="#main-content"/);
  assert.match(readFileSync(join(ROOT, 'app', 'layout.tsx'), 'utf8'), /id="main-content"/);
});
