// The published site: the gallery page, the themes' pack files, the previews and a fresh index.json. Never meta.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assembleSite } from '../scripts/assemble-site.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function repo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uvt-site-'));
  fs.cpSync(path.join(ROOT, 'site'), path.join(root, 'site'), { recursive: true });
  fs.mkdirSync(path.join(root, 'themes/ember'), { recursive: true });
  fs.mkdirSync(path.join(root, 'previews/ember'), { recursive: true });
  fs.mkdirSync(path.join(root, 'previews/orphan'), { recursive: true });
  fs.writeFileSync(path.join(root, 'themes/ember/theme.json'), '{"format":1,"name":"EMBER"}');
  fs.writeFileSync(path.join(root, 'themes/ember/emblem.bin'), 'xx');
  fs.writeFileSync(path.join(root, 'themes/ember/notes.txt'), 'private');
  fs.writeFileSync(path.join(root, 'themes/ember/meta.json'), JSON.stringify({ login: 'a', issue: 1, added: '2026-11-17', author: '', basedOn: '' }));
  for (const n of ['cyd.png', 'waveshare.png']) fs.writeFileSync(path.join(root, 'previews/ember', n), 'png');
  fs.writeFileSync(path.join(root, 'previews/orphan/cyd.png'), 'png');
  return root;
}
const list = (d, base = d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(path.join(d, e.name), base) : [path.relative(base, path.join(d, e.name))])).sort();

test('the site holds the page, the index, the pack files and the previews of listed themes only', () => {
  const root = repo(), out = path.join(root, '_site');
  const index = assembleSite(root, out);
  assert.equal(index.themes.length, 1);
  assert.deepEqual(list(out), ['gallery.css', 'gallery.js', 'index.html', 'index.json', 'previews/ember/cyd.png', 'previews/ember/waveshare.png', 'themes/ember/emblem.bin', 'themes/ember/theme.json', 'zip.js']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8')).themes[0].files, ['theme.json', 'emblem.bin']);
});

test('an empty repository still publishes the page with an empty index', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uvt-site-'));
  fs.cpSync(path.join(ROOT, 'site'), path.join(root, 'site'), { recursive: true });
  const out = path.join(root, '_site');
  assert.deepEqual(assembleSite(root, out), { version: 1, themes: [] });
  assert.ok(fs.existsSync(path.join(out, 'index.html')));
});

test('a theme with a missing preview stops the build', () => {
  const root = repo();
  fs.rmSync(path.join(root, 'previews/ember/waveshare.png'));
  assert.throws(() => assembleSite(root, path.join(root, '_site')), /ember.*waveshare\.png/);
});

test('the command line', () => {
  const root = repo();
  const r = spawnSync('node', ['scripts/assemble-site.mjs', root, path.join(root, '_site')], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(spawnSync('node', ['scripts/assemble-site.mjs'], { cwd: ROOT, encoding: 'utf8' }).status, 2);
});

// A 2.0 theme next to the 1.0 one: nested files, one picture per screen.
function repo2() {
  const root = repo();
  const t = path.join(root, 'themes/slick');
  for (const d of ['screens', 'sets', 'art']) fs.mkdirSync(path.join(t, d), { recursive: true });
  fs.writeFileSync(path.join(t, 'theme.json'), JSON.stringify({ format: 2, name: 'SLICK', screens: ['scan', 'menu'] }));
  fs.writeFileSync(path.join(t, 'screens/scan.json'), '{}'); fs.writeFileSync(path.join(t, 'screens/menu.json'), '{}');
  fs.writeFileSync(path.join(t, 'sets/bars.json'), '{}'); fs.writeFileSync(path.join(t, 'art/logo.art'), 'a');
  fs.writeFileSync(path.join(t, 'meta.json'), JSON.stringify({ login: 'b', issue: 2, added: '2026-12-01', author: '', basedOn: '', palette: 3 }));
  fs.mkdirSync(path.join(root, 'previews/slick'), { recursive: true });
  for (const n of ['scan.png', 'menu.png']) fs.writeFileSync(path.join(root, 'previews/slick', n), 'png');
  fs.writeFileSync(path.join(root, 'previews/slick/cyd.png'), 'stray');
  return root;
}

test('a 2.0 theme carries its nested files and one picture per screen', () => {
  const root = repo2(), out = path.join(root, '_site');
  const index = assembleSite(root, out);
  assert.equal(index.themes.length, 2);
  assert.deepEqual(list(out).filter((p) => p.includes('slick')), ['previews/slick/menu.png', 'previews/slick/scan.png',
    'themes/slick/art/logo.art', 'themes/slick/screens/menu.json', 'themes/slick/screens/scan.json', 'themes/slick/sets/bars.json', 'themes/slick/theme.json']);
  const t = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8')).themes.find((e) => e.folder === 'slick');
  assert.equal(t.format, 2); assert.equal(t.palette, 3); assert.deepEqual(t.screens, ['scan', 'menu']);
});

test('a 2.0 theme missing a screen picture stops the build', () => {
  const root = repo2();
  fs.rmSync(path.join(root, 'previews/slick/menu.png'));
  assert.throws(() => assembleSite(root, path.join(root, '_site')), /slick.*menu\.png/);
});

test('assemble refuses a bad path', () => {
  const root = repo2();
  const ok = (over) => ({ version: 1, themes: [{ folder: 'slick', name: 'SLICK', format: 2, palette: 0, screens: ['scan'], files: ['theme.json'], ...over }] });
  for (const [why, index] of Object.entries({
    'a v2 file going up': ok({ files: ['theme.json', '../x'] }),
    'a v2 file outside the 2.0 names': ok({ files: ['theme.json', 'screens/../../x.json'] }),
    'a v1 file name in a v1 theme': { version: 1, themes: [{ folder: 'ember', name: 'EMBER', format: 1, files: ['theme.json', '../x'] }] },
    'a 2.0 file name in a 1.0 theme': { version: 1, themes: [{ folder: 'ember', name: 'EMBER', format: 1, files: ['screens/scan.json'] }] },
    'a bad screen id': ok({ screens: ['../x'] }),
    'a bad folder': ok({ folder: '../x' }),
    'an unknown format': ok({ format: 3 }),
  })) {
    const out = path.join(root, '_site_' + why.replace(/\W/g, ''));
    assert.throws(() => assembleSite(root, out, index), /not allowed|unknown format/, why);
    assert.equal(fs.existsSync(out), false, why + ': nothing written');
  }
});

test('assemble refuses an index entry without its file lists', () => {
  const root = repo2();
  const ok = (over) => ({ version: 1, themes: [{ folder: 'slick', name: 'SLICK', format: 2, palette: 0, screens: ['scan'], files: ['theme.json'], ...over }] });
  for (const [why, index] of Object.entries({
    'files missing': ok({ files: undefined }),
    'files not a list': ok({ files: 'theme.json' }),
    'screens missing': ok({ screens: undefined }),
    'screens not a list': ok({ screens: 'scan' }),
    'a 2.0 entry without theme.json': ok({ files: ['screens/scan.json'] }),
    'a 1.0 entry with files not a list': { version: 1, themes: [{ folder: 'ember', name: 'EMBER', format: 1, files: {} }] },
  })) {
    const out = path.join(root, '_site_' + why.replace(/\W/g, ''));
    assert.throws(() => assembleSite(root, out, index), /files|screens|theme\.json/, why);
    assert.equal(fs.existsSync(out), false, why + ': nothing written');
  }
});
