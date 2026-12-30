// The gallery's index.json, built from the themes folder; and the check that a new theme does not reuse a name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildIndex, findClash } from '../scripts/build-index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function repo(themes) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uvt-index-'));
  fs.mkdirSync(path.join(root, 'themes'));
  for (const [folder, t] of Object.entries(themes)) {
    const d = path.join(root, 'themes', folder);
    fs.mkdirSync(d);
    if (t.json !== null) fs.writeFileSync(path.join(d, 'theme.json'), t.json ?? JSON.stringify({ format: 1, name: t.name }));
    for (const f of t.files || []) fs.writeFileSync(path.join(d, f), 'x');
    if (t.meta !== null) fs.writeFileSync(path.join(d, 'meta.json'), JSON.stringify(t.meta ?? { login: 'someone', issue: 7, added: '2026-11-17', author: 'Some One', basedOn: '' }));
  }
  return root;
}
const cli = (...args) => spawnSync('node', ['scripts/build-index.mjs', ...args], { cwd: ROOT, encoding: 'utf8' });

test('two themes give two entries, newest first, listing only the pack files', () => {
  const root = repo({
    ember: { name: 'EMBER', files: ['emblem.bin', 'notes.txt'] },
    'cosmic-two': { name: 'COSMIC TWO', files: ['radar.vid', 'alert.snd'], meta: { login: 'x', issue: 9, added: '2026-12-01', author: '', basedOn: 'ember' } },
  });
  assert.deepEqual(buildIndex(root), { version: 1, themes: [
    { folder: 'cosmic-two', name: 'COSMIC TWO', author: '', basedOn: 'ember', format: 1, files: ['theme.json', 'radar.vid', 'alert.snd'], login: 'x', issue: 9, added: '2026-12-01' },
    { folder: 'ember', name: 'EMBER', author: 'Some One', basedOn: '', format: 1, files: ['theme.json', 'emblem.bin'], login: 'someone', issue: 7, added: '2026-11-17' },
  ] });
});

test('the same date sorts by folder name, and no themes folder is an empty index', () => {
  const root = repo({ b: { name: 'B' }, a: { name: 'A' } });
  assert.deepEqual(buildIndex(root).themes.map((t) => t.folder), ['a', 'b']);
  assert.deepEqual(buildIndex(fs.mkdtempSync(path.join(os.tmpdir(), 'uvt-empty-'))), { version: 1, themes: [] });
});

test('a broken theme folder stops the build and names the folder', () => {
  for (const [what, t] of [['no meta.json', { name: 'X', meta: null }], ['no theme.json', { json: null }], ['bad theme.json', { json: '{not json' }], ['no name', { json: '{"format":1}' }], ['bad date', { name: 'X', meta: { login: 'a', issue: 1, added: 'yesterday', author: '', basedOn: '' } }]]) {
    assert.throws(() => buildIndex(repo({ broken: t })), /broken/, what);
  }
  assert.throws(() => buildIndex(repo({ 'bad name': { name: 'X' } })), /bad name/);
});

test('findClash: GRIMOIRE, the bundled flagship theme, is a taken name in any case', () => {
  for (const name of ['GRIMOIRE', 'Grimoire', ' grimoire ']) assert.match(findClash({ themes: [] }, { folder: 'mine', name }) || '', /belongs to a built-in theme/, name);
  assert.equal(findClash({ themes: [] }, { folder: 'grimoire-red', name: 'GRIMOIRE RED' }), null, 'a remix under its own name is fine');
});

test('findClash: EM3RITUS, the owner\'s theme that ships with v2.2.0, is a taken name in any case', () => {
  for (const name of ['EM3RITUS', 'Em3ritus', ' em3ritus ']) assert.match(findClash({ themes: [] }, { folder: 'mine', name }) || '', /belongs to a built-in theme/, name);
  assert.equal(findClash({ themes: [] }, { folder: 'em3ritus-red', name: 'EM3RITUS RED' }), null, 'a remix under its own name is fine');
});

test('findClash: folder and name are compared without case, and built-in names are taken', () => {
  const index = { version: 1, themes: [{ folder: 'ember', name: 'Midnight Ember' }] };
  assert.match(findClash(index, { folder: 'EMBER', name: 'NEW' }), /folder/);
  assert.match(findClash(index, { folder: 'new', name: 'MIDNIGHT  EMBER ' }), /already has a theme called/);
  for (const n of ['UMBRAVOX', 'baph0mau5', 'Cvlt of Baph0mau5', 'COSMIC MUFFIN', 'SLICK', 'slick', 'Cvlt']) assert.match(findClash(index, { folder: 'new', name: n }), /built-in/);
  assert.equal(findClash(index, { folder: 'new', name: 'NEW' }), null);
  assert.equal(findClash({ version: 1, themes: [] }, { folder: 'ember', name: 'EMBER' }), null);
});

test('the command writes index.json, and reports a clash with one line', () => {
  const root = repo({ ember: { name: 'EMBER' } });
  const out = path.join(root, 'index.json');
  const r = cli(root, '--out', out);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).themes[0].folder, 'ember');
  const clash = cli(root, '--clash', 'ember2', 'ember');
  assert.equal(clash.status, 1);
  assert.equal(clash.stdout.trim().split('\n').length, 1);
  assert.equal(cli(root, '--clash', 'fresh', 'FRESH').status, 0);
  const broken = cli(repo({ broken: { name: 'X', meta: null } }), '--out', out);
  assert.equal(broken.status, 1); assert.match(broken.stderr, /broken/);
  assert.equal(cli().status, 2);
});

test('a 2.0 theme keeps any built-in palette, and one that does not exist becomes 0', () => {
  const root = repo({ ember: { name: 'EMBER' } }), d = path.join(root, 'themes', 'grim');
  fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'theme.json'), JSON.stringify({ format: 2, name: 'GRIM', screens: ['scan'] }));
  const at = (palette) => { fs.writeFileSync(path.join(d, 'meta.json'), JSON.stringify({ login: 'x', issue: 4, added: '2026-12-02', author: 'A', basedOn: '', palette })); return buildIndex(root).themes.find((e) => e.folder === 'grim').palette; };
  assert.deepEqual([4, 10, 11, -1, 1.5, '10'].map(at), [4, 10, 0, 0, 0, 0]);
});

test('a 2.0 theme is listed with its palette, screens and files with their subfolders', () => {
  const root = repo({ ember: { name: 'EMBER' } });
  const d = path.join(root, 'themes', 'slick');
  for (const f of ['screens/scan.json', 'screens/menu.json', 'sets/bars.json', 'art/logo.art']) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), 'x'); }
  fs.writeFileSync(path.join(d, 'theme.json'), JSON.stringify({ format: 2, name: 'SLEEK', screens: ['scan', 'menu'] }));
  fs.writeFileSync(path.join(d, 'meta.json'), JSON.stringify({ login: 'x', issue: 4, added: '2026-12-02', author: 'A', basedOn: '', palette: 3 }));
  fs.writeFileSync(path.join(d, 'notes.txt'), 'x');
  const t = buildIndex(root).themes.find((e) => e.folder === 'slick');
  assert.deepEqual(t, { folder: 'slick', name: 'SLEEK', author: 'A', basedOn: '', format: 2, palette: 3, screens: ['scan', 'menu'],
    files: ['theme.json', 'art/logo.art', 'screens/menu.json', 'screens/scan.json', 'sets/bars.json'], login: 'x', issue: 4, added: '2026-12-02' });
  assert.equal('palette' in buildIndex(root).themes.find((e) => e.folder === 'ember'), false, 'v1 entries are unchanged');
  assert.match(findClash(buildIndex(root), { folder: 'new', name: 'sleek' }), /already has a theme called SLEEK/);
});

test('a theme.json or meta.json starting with a byte order mark is indexed, as staging reads it', () => {
  const bom = '﻿';
  const root = repo({ bomb: { json: bom + JSON.stringify({ format: 1, name: 'BOMB' }), meta: null } });
  fs.writeFileSync(path.join(root, 'themes', 'bomb', 'meta.json'), bom + JSON.stringify({ login: 'x', issue: 1, added: '2026-12-01', author: 'A', basedOn: '' }));
  assert.equal(buildIndex(root).themes.find((e) => e.folder === 'bomb').name, 'BOMB');
});
