#!/usr/bin/env node
// Runs the pinned firmware's 2.0 theme checker (tools/v2-preview.mjs) on a theme folder, under a time limit.
//
//   node scripts/check-v2.mjs --fw <dir> --dir <dir> --palette N --out <dir>
//        exit 0 when the theme passes; exit 1 with one line on stdout when it does not; exit 2 on bad usage
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const NO_TOOL = '2.0 themes are accepted from the UMBRAVOX 2.0 release on.';
const TOO_SLOW = 'The check took too long; the theme is too heavy to check.';
const COULD_NOT = 'The checks could not finish. A maintainer will look at it.';

// The first non-empty line, without control characters, at most 200 characters.
function refusalLine(stdout) {
  for (const raw of String(stdout || '').split('\n')) {
    const line = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
    if (line) return line;
  }
  return '';
}

export function runCheck({ fw, dir, palette, out, timeoutMs = 300000 }) {
  const tool = path.join(fw, 'tools', 'v2-preview.mjs');
  if (!fs.existsSync(tool)) return { ok: false, line: NO_TOOL };
  if (String(dir).startsWith('-') || String(out).startsWith('-')) return { ok: false, line: COULD_NOT };
  const r = spawnSync(process.execPath,
    ['--max-old-space-size=1024', tool, dir, '--palette', String(palette), '--out', out],
    { encoding: 'utf8', timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.error && r.error.code === 'ETIMEDOUT') return { ok: false, line: TOO_SLOW };
  if (r.error || r.signal) return { ok: false, line: COULD_NOT };
  // A pass counts only when the checker wrote its result: a tool that exits 0 and wrote nothing did not check.
  if (r.status === 0) return fs.existsSync(path.join(out, 'check.json')) ? { ok: true } : { ok: false, line: COULD_NOT };
  if (r.status === 1) return { ok: false, line: refusalLine(r.stdout) || COULD_NOT };
  return { ok: false, line: COULD_NOT };
}

// Is this file the one node was started on? Compared by real path, so a symlinked start still counts.
function isMain() {
  try { return !!process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch (e) { return false; }
}

if (isMain()) {
  const a = process.argv.slice(2);
  let bad = false;
  const get = (k) => {
    const i = a.indexOf(k);
    if (i < 0) return undefined;
    const v = a[i + 1];
    if (v === undefined || v.startsWith('-')) { bad = true; return undefined; }
    return v;
  };
  const fw = get('--fw'), dir = get('--dir'), out = get('--out'), pal = get('--palette');
  if (bad || !fw || !dir || !out) {
    console.error('usage: check-v2.mjs --fw <dir> --dir <dir> --palette N --out <dir>');
    process.exit(2);
  }
  const res = runCheck({ fw, dir, palette: pal === undefined ? 0 : pal, out });
  if (res.ok) process.exit(0);
  console.log(res.line);
  process.exit(1);
}
