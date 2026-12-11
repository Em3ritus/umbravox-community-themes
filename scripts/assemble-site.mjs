#!/usr/bin/env node
// Build the published site: the gallery page, a fresh index.json, and for each listed theme its pack files and its
// preview pictures (cyd.png and waveshare.png for a 1.0 theme, <screen id>.png per screen for a 2.0 theme).
// meta.json and anything else in a theme folder stay out. Every path is checked against its format's rule before
// anything is written.
//
//   node scripts/assemble-site.mjs <root> <out>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndex } from './build-index.mjs';
import { PACK_FILES, FOLDER_RE, V2_PATH_RE } from './zipread.mjs';

const V1_PREVIEWS = ['cyd.png', 'waveshare.png'];
const SCREEN_ID_RE = /^[a-z0-9_]{1,15}$/;

// One index entry -> {files, previews}, the relative paths to copy, each checked against the rule for its format.
function pathsOf(t) {
  const bad = (what) => new Error('themes/' + String(t.folder) + ': ' + what + ' is not allowed');
  if (typeof t.folder !== 'string' || !FOLDER_RE.test(t.folder)) throw bad('the folder name');
  if (t.format !== 1 && t.format !== 2) throw new Error('themes/' + t.folder + ': unknown format ' + JSON.stringify(t.format));
  if (!Array.isArray(t.files)) throw new Error('themes/' + t.folder + ': the list of files is missing');
  const files = t.files;
  const fileOk = t.format === 2 ? (n) => typeof n === 'string' && V2_PATH_RE.test(n) : (n) => PACK_FILES.includes(n);
  for (const n of files) if (!fileOk(n)) throw bad('the file ' + JSON.stringify(n));
  if (t.format === 1) return { files, previews: V1_PREVIEWS };
  if (!files.includes('theme.json')) throw new Error('themes/' + t.folder + ': the list of files has no theme.json');
  if (!Array.isArray(t.screens)) throw new Error('themes/' + t.folder + ': the list of screens is missing');
  const screens = t.screens;
  if (screens.length < 1) throw new Error('themes/' + t.folder + ' lists no screens');
  for (const i of screens) if (typeof i !== 'string' || !SCREEN_ID_RE.test(i)) throw bad('the screen id ' + JSON.stringify(i));
  return { files, previews: screens.map((i) => i + '.png') };
}

// index: for tests only; the published site is always built from a fresh buildIndex(root).
export function assembleSite(root, out, index = buildIndex(root)) {
  const plan = index.themes.map((t) => ({ folder: t.folder, ...pathsOf(t) }));
  for (const p of plan) {
    for (const n of p.previews) if (!fs.existsSync(path.join(root, 'previews', p.folder, n))) throw new Error('themes/' + p.folder + ' has no previews/' + p.folder + '/' + n);
  }
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  for (const e of fs.readdirSync(path.join(root, 'site'), { withFileTypes: true })) {
    if (e.isFile()) fs.copyFileSync(path.join(root, 'site', e.name), path.join(out, e.name));
  }
  for (const p of plan) {
    fs.mkdirSync(path.join(out, 'previews', p.folder), { recursive: true });
    for (const n of p.files) {
      const dst = path.join(out, 'themes', p.folder, n);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(path.join(root, 'themes', p.folder, n), dst);
    }
    for (const n of p.previews) fs.copyFileSync(path.join(root, 'previews', p.folder, n), path.join(out, 'previews', p.folder, n));
  }
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index, null, 1) + '\n');
  return index;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [root, out] = process.argv.slice(2);
  if (!root || !out) { process.stderr.write('usage: node scripts/assemble-site.mjs <root> <out>\n'); process.exit(2); }
  try { const i = assembleSite(root, out); process.stdout.write('site assembled in ' + out + ': ' + i.themes.length + ' theme(s)\n'); }
  catch (e) { process.stderr.write('assemble-site: ' + e.message + '\n'); process.exit(1); }
}
