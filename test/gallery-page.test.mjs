// The gallery page: each theme's card, built as text so it can be tested without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cardHtml, escapeHtml, zipPaths, doneMessage, DESIGNER, DESIGNER_V2, REPO, V2_PATH_RE as SITE_V2_RE } from '../site/gallery.js';
import { makeZip } from '../site/zip.js';
import { readZip, V2_PATH_RE } from '../scripts/zipread.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = (o = {}) => ({ folder: 'ember', name: 'EMBER', author: 'Some One', basedOn: '', format: 1, files: ['theme.json', 'emblem.bin'], login: 'someone', issue: 7, added: '2026-11-17', ...o });

test('where the designer and the repository are', () => {
  assert.equal(DESIGNER, 'https://em3ritus.github.io/umbravox/designer/');
  assert.equal(REPO, 'Em3ritus/umbravox-community-themes');
});

test('text from a submission is escaped', () => {
  assert.equal(escapeHtml('<b>"A" & \'B\'</b>'), '&lt;b&gt;&quot;A&quot; &amp; &#39;B&#39;&lt;/b&gt;');
  const html = cardHtml(entry({ name: '<b>X</b>', author: 'A"B<script>' }));
  assert.equal(html.includes('<b>X</b>'), false);
  assert.equal(html.includes('<script>'), false);
  assert.ok(html.includes('&lt;b&gt;X&lt;/b&gt;'));
  assert.ok(html.includes('A&quot;B&lt;script&gt;'));
});

test('a card links to the designer, both pictures, the zip and the report form', () => {
  const html = cardHtml(entry());
  assert.ok(html.includes('href="https://em3ritus.github.io/umbravox/designer/?theme=ember"'));
  assert.ok(html.includes('src="previews/ember/cyd.png"'));
  assert.ok(html.includes('src="previews/ember/waveshare.png"'));
  assert.equal((html.match(/loading="lazy"/g) || []).length, 2);
  assert.equal((html.match(/ alt="[^"]{8,}"/g) || []).length, 2);
  assert.match(html, /width="480" height="360"/); assert.match(html, /width="480" height="320"/);
  assert.ok(html.includes('data-zip="ember"'));
  assert.ok(html.includes('href="https://github.com/Em3ritus/umbravox-community-themes/issues/new?template=report-theme.yml&amp;theme=ember"'));
  assert.ok(html.includes('Open in designer')); assert.ok(html.includes('Download zip')); assert.ok(html.includes('Report'));
});

test('author and based-on show only when set', () => {
  assert.ok(cardHtml(entry()).includes('by Some One'));
  assert.equal(cardHtml(entry({ author: '' })).includes('by '), false);
  assert.equal(cardHtml(entry()).includes('Based on'), false);
  const b = cardHtml(entry({ basedOn: 'cosmic-two' }));
  assert.ok(b.includes('Based on')); assert.ok(b.includes('href="#cosmic-two"'));
  assert.equal(cardHtml(entry({ basedOn: '../x' })).includes('Based on'), false);
});

test('an entry with a folder name that is not allowed makes no card', () => {
  for (const folder of ['../x', 'a b', '', 'a"b']) assert.equal(cardHtml(entry({ folder })), '');
});

test('the page: viewport, the content notice, nothing loaded from another host', () => {
  const html = fs.readFileSync(path.join(ROOT, 'site/index.html'), 'utf8');
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.ok(html.includes('Themes are made by other people and are checked for format only.'));
  assert.match(html, /<main id="cards"/);
  assert.match(html, /<title>[^<]+<\/title>/);
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (/^https?:/.test(m[1])) assert.match(m[1], /^https:\/\/(github\.com\/Em3ritus\/|em3ritus\.github\.io\/)/, m[1]);
  }
  assert.equal(/<script(?![^>]*\ssrc="gallery\.js")[^>]*>/.test(html), false, 'only gallery.js, no inline script');
  const css = fs.readFileSync(path.join(ROOT, 'site/gallery.css'), 'utf8');
  assert.match(css, /prefers-color-scheme: dark/);
  assert.equal(/url\(|@import/.test(css), false);
});

test('the browser-side zip is one the submission reader accepts', () => {
  const data = new TextEncoder().encode('{"format":1,"name":"EMBER"}');
  const r = readZip(makeZip([{ path: 'ember/theme.json', data }, { path: 'ember/emblem.bin', data: new Uint8Array([1, 2]) }]));
  assert.equal(r.ok, true, r.error);
  assert.equal(r.folder, 'ember');
});

const SLICK = ['scan', 'home', 'detail', 'map', 'log', 'stats', 'set1', 'set2', 'about', 'radar', 'alert', 'boot'];
const v2 = (o = {}) => ({ folder: 'slick', name: 'SLICK', author: 'Some One', basedOn: '', format: 2, palette: 'dark', screens: SLICK,
  files: ['theme.json', 'screens/scan.json', 'art/logo.art'], login: 'someone', issue: 9, added: '2026-12-10', ...o });

test('2.0: the card has the mark, the 2.0 editor link, one main picture and the rest in a details', () => {
  const html = cardHtml(v2());
  assert.ok(html.includes('2.0 \u00b7 Waveshare'));
  assert.ok(html.includes('href="https://em3ritus.github.io/umbravox/designer/v2/?theme=slick"'));
  assert.equal(DESIGNER_V2, 'https://em3ritus.github.io/umbravox/designer/v2/');
  assert.ok(html.includes('Open in editor')); assert.ok(html.includes('Download zip')); assert.ok(html.includes('data-zip="slick"'));
  assert.equal(html.includes('cyd.png'), false);
  const [before, details] = html.split('<details');
  assert.ok(before.includes('src="previews/slick/scan.png"'));
  assert.equal((details.match(/<img /g) || []).length, 11);
  assert.equal((details.match(/loading="lazy"/g) || []).length, 11);
  assert.equal(details.includes('previews/slick/scan.png'), false);
  assert.ok(details.includes('src="previews/slick/boot.png"'));
  assert.match(details, /<summary>Screens/);
});

test('2.0: without a scan screen the first screen is the main picture', () => {
  const html = cardHtml(v2({ screens: ['home', 'map'] }));
  assert.ok(html.split('<details')[0].includes('previews/slick/home.png'));
  assert.equal(cardHtml(v2({ screens: ['home'] })).includes('<details'), false);
});

test('2.0: text is escaped and unsafe screen ids or folders give no picture or card', () => {
  const html = cardHtml(v2({ name: '<b>X</b>', author: 'A"B<script>', screens: ['scan', '"><script>x', '../a'] }));
  assert.equal(html.includes('<b>X</b>'), false); assert.equal(html.includes('<script>'), false);
  assert.ok(html.includes('&lt;b&gt;X&lt;/b&gt;'));
  assert.equal(html.includes('..'), false);
  assert.equal(cardHtml(v2({ folder: '../x' })), '');
});

test('1.0 cards do not change when a 2.0 entry is added to the code', () => {
  const html = cardHtml(entry());
  assert.equal(html.includes('<details'), false); assert.equal(html.includes('2.0'), false);
  assert.ok(html.includes('Open in designer'));
});

test('2.0 download keeps only paths the 2.0 rule allows', () => {
  const t = v2({ files: ['theme.json', 'screens/scan.json', '../evil', 'screens/BAD.json', 'emblem.bin', 'art/a.art', 'x/y.json'] });
  assert.deepEqual(zipPaths(t), ['theme.json', 'screens/scan.json', 'art/a.art']);
  assert.deepEqual(zipPaths(entry({ files: ['theme.json', 'emblem.bin', 'evil.exe'] })), ['theme.json', 'emblem.bin']);
});

test('the gallery copy of the 2.0 path rule is the submission reader\'s', () => {
  assert.equal(SITE_V2_RE.source, V2_PATH_RE.source);
});

test('the download message: 2.0 says to choose the theme on the device, 1.0 is unchanged', () => {
  assert.equal(doneMessage(v2()), 'Downloaded slick.zip. Unzip it, copy the slick folder into the themes folder on the SD card, then choose it under MENU > THEMES.');
  assert.equal(doneMessage(entry()), 'Downloaded ember.zip. Unzip it and copy the ember folder into the themes folder on the SD card.');
});
