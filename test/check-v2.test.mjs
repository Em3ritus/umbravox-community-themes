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
// A tool that passes the way the real one does: it writes check.json into the out folder (argv[6]).
const WRITES = 'import fs from "node:fs"; fs.mkdirSync(process.argv[6], { recursive: true }); fs.writeFileSync(process.argv[6] + "/check.json", "{}");';
const run = (fw, extra = {}) => runCheck({ fw, dir: '/nonexistent-in', palette: 0, out: '/nonexistent-out', ...extra });

test('ok when the tool exits 0 and wrote its result', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'v2out-'));
  assert.deepEqual(run(fakeFw(WRITES), { out }), { ok: true });
});

test('a tool that exits 0 and writes nothing did not finish', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'v2out-'));
  assert.deepEqual(run(fakeFw('process.exit(0);'), { out }), { ok: false, line: FAIL });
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
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'v2out-')), 'o');
  const fw = fakeFw('const a = process.argv.slice(2); if (!(a[0]==="/in x" && a[1]==="--palette" && a[2]==="3" && a[3]==="--out" && a[4]===' + JSON.stringify(out) + ')) process.exit(1);' + WRITES);
  assert.deepEqual(run(fw, { dir: '/in x', palette: 3, out }), { ok: true });
});

test('the command line prints the line and exits 1 on a refusal', () => {
  const fw = fakeFw('console.log("nope"); process.exit(1);');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'check-v2.mjs'), '--fw', fw, '--dir', 'd', '--palette', '2', '--out', 'o'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.equal(r.stdout.trim(), 'nope');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'v2out-'));
  const ok = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'check-v2.mjs'), '--fw', fakeFw(WRITES), '--dir', 'd', '--palette', '2', '--out', out], { encoding: 'utf8' });
  assert.equal(ok.status, 0);
});

test('the command line runs when started through a symlink', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2link-'));
  const link = path.join(dir, 'check-link.mjs');
  fs.symlinkSync(path.join(ROOT, 'scripts', 'check-v2.mjs'), link);
  const out = path.join(dir, 'out');
  const r = spawnSync(process.execPath, [link, '--fw', fakeFw(WRITES), '--dir', 'd', '--palette', '0', '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(out, 'check.json')));
  const nope = spawnSync(process.execPath, [link], { encoding: 'utf8' });
  assert.equal(nope.status, 2, 'it ran: usage error');
});

test('exit 1 line: first non-empty, control characters stripped', () => {
  const fw = fakeFw('process.stdout.write("\\n\\x1b[31mBad\\x07 line\\n"); process.exit(1);');
  const r = run(fw);
  assert.equal(r.ok, false);
  assert.equal(r.line, '[31mBad line');
  assert.ok([...r.line].every((c) => c.charCodeAt(0) >= 0x20 && c.charCodeAt(0) !== 0x7f));
});

test('exit 1 line is capped at 200 characters', () => {
  const r = run(fakeFw('console.log("a".repeat(500)); process.exit(1);'));
  assert.equal(r.line.length, 200);
});

test('exit 1 with only control characters gives the could-not-finish line', () => {
  assert.deepEqual(run(fakeFw('console.log("\\x07\\x1b"); process.exit(1);')), { ok: false, line: FAIL });
});

test('a tool that kills itself with SIGKILL gives the could-not-finish line', () => {
  assert.deepEqual(run(fakeFw('process.kill(process.pid, "SIGKILL");')), { ok: false, line: FAIL });
});

test('dir or out starting with a dash is refused without spawning', () => {
  const fw = fakeFw('process.exit(0);');
  assert.deepEqual(run(fw, { dir: '--evil' }), { ok: false, line: FAIL });
  assert.deepEqual(run(fw, { out: '-x' }), { ok: false, line: FAIL });
});

test('the command line refuses missing or dash-leading values with exit 2', () => {
  const fw = fakeFw('process.exit(0);');
  const cli = (...a) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'check-v2.mjs'), ...a], { encoding: 'utf8' });
  for (const a of [
    ['--fw', fw, '--dir', '--out', 'o'],
    ['--fw', fw, '--dir', '-d', '--out', 'o'],
    ['--fw', fw, '--dir', 'd', '--out', '-o'],
    ['--fw', '-f', '--dir', 'd', '--out', 'o'],
    ['--fw', fw, '--dir', 'd', '--out', 'o', '--palette', '-1'],
    ['--fw', fw, '--dir', 'd', '--out', 'o', '--palette'],
    ['--fw', fw, '--dir', 'd'],
  ]) {
    const r = cli(...a);
    assert.equal(r.status, 2, a.join(' '));
    assert.match(r.stderr, /usage/);
  }
});

test('real firmware', (t) => {
  const fw = process.env.UMBRAVOX_FW;
  if (!fw) return t.skip('skipped: set UMBRAVOX_FW');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'v2out-'));
  const r = runCheck({ fw, dir: path.join(ROOT, 'test', 'fixtures', 'v2', 'slick'), palette: 3, out });
  assert.deepEqual(r, { ok: true });
  assert.equal(fs.readdirSync(out).filter((f) => f.endsWith('.png')).length, 12);
});
