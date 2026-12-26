// App version and commit for /api/health and the browser error report.
// The commit is accepted only as hex, so a mis-set value cannot leak into the response.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const VERSION = /^\d+\.\d+\.\d+$/;
const COMMIT = /^[0-9a-f]{7,40}$/;

function readPackageJson() {
  const attempts = [
    () => readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    () => readFileSync(join(process.cwd(), 'package.json'), 'utf8'),
    () => readFileSync(join(process.cwd(), 'app-v1', 'package.json'), 'utf8'),
  ];
  for (const attempt of attempts) {
    try { return attempt(); } catch { /* try the next place the file lives */ }
  }
  return '{"version":""}';
}

export function appVersion(read = readPackageJson) {
  try {
    const version = String(JSON.parse(read()).version ?? '').trim();
    if (VERSION.test(version)) return version;
  } catch { /* unreadable package.json */ }
  return '0.0.0';
}

/** First 12 hex characters of VERCEL_GIT_COMMIT_SHA, or null when that is unset or not a commit. */
export function appCommit(env = process.env) {
  const raw = String(env.VERCEL_GIT_COMMIT_SHA ?? '').trim().toLowerCase();
  if (!COMMIT.test(raw)) return null;
  return raw.slice(0, 12);
}
