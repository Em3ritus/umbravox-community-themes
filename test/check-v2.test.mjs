// The wrapper around the pinned firmware's 2.0 theme checker: fake firmware folders cover every outcome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runCheck } from '../scripts/check-v2.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAIL = 'The checks could not finish. A maintainer will look at it.';

function fakeFw(script) {
  const fw = fs.mkdtempSync(path.join(os.tmpdir(), 'fakefw-'));
  if (script !== null) {
    fs.mkdirSync(path.join(fw, 'tools'));
    fs.writeFileSync(path.join(fw, 'tools', 'v2-preview.mjs'), script);
  }
  return fw;
}
const run = (fw, extra = {}) => runCheck({ fw, dir: '/nonexistent-in', palette: 0, out: '/nonexistent-out', ...extra });

test('ok when the tool exits 0', () => {
  assert.deepEqual(run(fakeFw('process.exit(0);')), { ok: true });
});

test('exit 1 returns the first stdout line, trimmed', () => {
  const fw = fakeFw('console.log("  The scan screen is missing a meter.  "); console.log("more"); process.exit(1);');
  assert.deepEqual(run(fw), { ok: false, line: 'The scan screen is missing a meter.' });
});

test('exit 1 with no output returns the could-not-finish line', () => {
  assert.deepEqual(run(fakeFw('process.exit(1);')), { ok: false, line: FAIL });
});

test('exit 3 and exit 2 return the could-not-finish line', () => {
  assert.deepEqual(run(fakeFw('console.error("no wasm"); process.exit(3);')), { ok: false, line: FAIL });
  assert.deepEqual(run(fakeFw('process.exit(2);')), { ok: false, line: FAIL });
});

test('a tool that never ends is killed at the time limit', () => {
  const t0 = Date.now();
  const r = run(fakeFw('setInterval(() => {}, 1000);'), { timeoutMs: 500 });
  assert.deepEqual(r, { ok: false, line: 'The check took too long; the theme is too heavy to check.' });
  assert.ok(Date.now() - t0 < 10000);
});

test('old pin: no tool file', () => {
  assert.deepEqual(run(fakeFw(null)), { ok: false, line: '2.0 themes are accepted from the UMBRAVOX 2.0 release on.' });
});

test('the tool gets the palette, dir and out as arguments', () => {
  const fw = fakeFw('const a = process.argv.slice(2); process.exit(a[0]==="/in x" && a[1]==="--palette" && a[2]==="3" && a[3]==="--out" && a[4]==="/o" ? 0 : 1);');
  assert.deepEqual(run(fw, { dir: '/in x', palette: 3, out: '/o' }), { ok: true });
});

test('the command line prints the line and exits 1 on a refusal', () => {
  const fw = fakeFw('console.log("nope"); process.exit(1);');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'check-v2.mjs'), '--fw', fw, '--dir', 'd', '--palette', '2', '--out', 'o'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.equal(r.stdout.trim(), 'nope');
  const ok = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'check-v2.mjs'), '--fw', fakeFw('process.exit(0);'), '--dir', 'd', '--palette', '2', '--out', 'o'], { encoding: 'utf8' });
  assert.equal(ok.status, 0);
});

test('real firmware', (t) => {
  const fw = process.env.UMBRAVOX_FW;
  if (!fw) return t.skip('skipped: set UMBRAVOX_FW');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'v2out-'));
  const r = runCheck({ fw, dir: path.join(ROOT, 'test', 'fixtures', 'v2', 'slick'), palette: 3, out });
  assert.deepEqual(r, { ok: true });
  assert.equal(fs.readdirSync(out).filter((f) => f.endsWith('.png')).length, 12);
});
