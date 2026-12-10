// Unpacking a submitted zip: one theme folder, only the four pack files, within strict limits. Anything else is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { readZip, LIMITS } from '../scripts/zipread.mjs';
import { zip, text, THEME } from './_zip.mjs';

const bad = (bytes, re, limits) => {
  const r = readZip(bytes, limits);
  assert.equal(r.ok, false, 'expected a refusal');
  assert.match(r.error, re);
};

test('the limits', () => {
  assert.deepEqual(LIMITS, { zipBytes: 2097152, entries: 5, totalBytes: 2097152 });
});

test('a zip shaped like the designer writes it is read byte for byte', () => {
  const emblem = new Uint8Array([1, 2, 3, 4, 5]);
  const r = readZip(zip([{ name: 'ember/theme.json', data: THEME }, { name: 'ember/emblem.bin', data: emblem }]));
  assert.equal(r.ok, true, r.error);
  assert.equal(r.folder, 'ember');
  assert.deepEqual(r.files.map((f) => f.name), ['theme.json', 'emblem.bin']);
  assert.deepEqual([...r.files[0].data], [...THEME]);
  assert.deepEqual([...r.files[1].data], [...emblem]);
});

test('a re-zipped pack (deflate, with a folder entry) is read too', () => {
  const vid = new Uint8Array(5000).fill(7);
  const r = readZip(zip([{ name: 'ember/', data: new Uint8Array(0) }, { name: 'ember/theme.json', data: THEME, deflate: true }, { name: 'ember/radar.vid', data: vid, deflate: true }]));
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.files.map((f) => f.name), ['theme.json', 'radar.vid']);
  assert.equal(r.files[1].data.length, 5000);
});

test('not a zip, an empty input and a truncated zip are refused', () => {
  bad(text('hello, not a zip at all'), /not a zip/i);
  bad(new Uint8Array(0), /not a zip/i);
  const z = zip([{ name: 'ember/theme.json', data: THEME }]);
  bad(z.subarray(0, z.length - 30), /not a zip|damaged/i);
});

test('a zip over the size limit is refused before it is read', () => {
  bad(new Uint8Array(LIMITS.zipBytes + 1), /too big/i);
});

test('names that leave the folder are refused', () => {
  for (const name of ['../theme.json', '/theme.json', 'ember/../theme.json', 'ember\\theme.json', 'a/b/theme.json', 'C:/ember/theme.json', 'ember//theme.json']) {
    bad(zip([{ name, data: THEME }]), /name|folder/i);
  }
});

test('a file at the top level, with no folder, is refused', () => {
  bad(zip([{ name: 'theme.json', data: THEME }]), /folder/i);
});

test('a folder name the device would not accept is refused', () => {
  for (const f of ['my theme', 'a.b', 'x'.repeat(32), 'thème']) bad(zip([{ name: f + '/theme.json', data: THEME }]), /folder/i);
});

test('two folders are refused', () => {
  bad(zip([{ name: 'a/theme.json', data: THEME }, { name: 'b/emblem.bin', data: THEME }]), /one folder/i);
});

test('a file that is not one of the four pack files is refused', () => {
  for (const n of ['readme.txt', 'preview.png', 'theme.json.exe', 'THEME.JSON', '.hidden']) {
    bad(zip([{ name: 'ember/theme.json', data: THEME }, { name: 'ember/' + n, data: THEME }]), /not a theme file/i);
  }
});

test('the same file twice is refused', () => {
  bad(zip([{ name: 'ember/theme.json', data: THEME }, { name: 'ember/theme.json', data: THEME }]), /twice/i);
});

test('a zip with no theme.json is refused', () => {
  bad(zip([{ name: 'ember/emblem.bin', data: THEME }]), /theme\.json/);
});

test('too many entries are refused', () => {
  const many = ['theme.json', 'emblem.bin', 'radar.vid', 'alert.snd'].map((n) => ({ name: 'ember/' + n, data: THEME }));
  bad(zip([{ name: 'ember/', data: new Uint8Array(0) }, ...many, { name: 'ember/x', data: THEME }]), /too many/i);
  bad(zip([{ name: 'ember/theme.json', data: THEME }], { count: 600 }), /too many|damaged/i);
});

test('a symbolic link entry is refused', () => {
  bad(zip([{ name: 'ember/theme.json', data: text('/etc/passwd'), attr: (0o120777 << 16) >>> 0 }]), /link/i);
});

test('an encrypted entry and an unknown compression method are refused', () => {
  bad(zip([{ name: 'ember/theme.json', data: THEME, flags: 0x0801 }]), /encrypted/i);
  bad(zip([{ name: 'ember/theme.json', data: THEME, method: 12 }]), /compression/i);
});

test('a checksum that does not match is refused', () => {
  bad(zip([{ name: 'ember/theme.json', data: THEME, crc: 12345 }]), /checksum/i);
});

test('a stored entry whose two sizes differ is refused', () => {
  bad(zip([{ name: 'ember/theme.json', data: THEME, usize: THEME.length + 4 }]), /size|damaged/i);
});

test('an entry that claims 10 bytes but inflates to 3 MB is refused by the inflate limit', () => {
  const bomb = new Uint8Array(zlib.deflateRawSync(new Uint8Array(3 * 1024 * 1024)));
  assert.ok(bomb.length < 10000, 'the bomb is small on disk');
  bad(zip([{ name: 'ember/theme.json', data: new Uint8Array(0), method: 8, raw: bomb, usize: 10, crc: 0 }]), /size|too big/i);
});

test('entries whose declared sizes add up past the total limit are refused', () => {
  const half = new Uint8Array(700000);
  bad(zip([{ name: 'ember/theme.json', data: THEME }, { name: 'ember/radar.vid', data: half, deflate: true }, { name: 'ember/alert.snd', data: half, deflate: true }, { name: 'ember/emblem.bin', data: half, deflate: true }]), /too big/i,
    { ...LIMITS, totalBytes: 2000000 });
});

test('an entry pointing outside the file is refused', () => {
  const z = zip([{ name: 'ember/theme.json', data: THEME }]);
  const dv = new DataView(z.buffer);
  const cd = dv.getUint32(z.length - 22 + 16, true);
  dv.setUint32(cd + 42, 0x7fffffff, true);                     // local header offset far past the end
  bad(z, /damaged/i);
});

test('a trailing comment after the zip is tolerated only as a zip comment', () => {
  const r = readZip(zip([{ name: 'ember/theme.json', data: THEME }], { trailer: text('junk') }));
  assert.equal(r.ok, false);
});

// ---- format 2: a theme.json with "format": 2 switches to the 2.0 rules ----
import { V2_PATH_RE, V2_LIMITS, folderName } from '../scripts/zipread.mjs';
import { slickFiles } from './_zip.mjs';

const SLICK = slickFiles();
const under = (dir, files) => files.map((f) => ({ ...f, name: dir + f.name }));
const withFile = (name, data) => zip([...SLICK, { name, data }]);
const oneLine = (r) => { assert.equal(r.ok, false, 'expected a refusal'); assert.equal(/\n/.test(r.error), false, r.error); return r.error; };
const sortedNames = (r) => r.files.map((f) => f.name).sort();

test('the 2.0 path rule is the firmware designer\'s, and the 2.0 limits', () => {
  assert.equal(V2_PATH_RE.source, String.raw`^(theme\.json|(screens|sets)\/[a-z0-9_]{1,15}\.json|art\/[a-z0-9_-]{1,19}\.art|fonts\/[a-z0-9_-]{1,19}\.fnt|video\/[a-z0-9_-]{1,19}\.vid)$`);
  assert.deepEqual(V2_LIMITS, {
    zipBytes: 2097152, totalBytes: 1638400, files: 64,
    sizes: { theme: 8192, screens: 16384, sets: 16384, art: 196608, fonts: 12800, video: 393216 },
    counts: { screens: 32, sets: 4, art: 16, fonts: 4, video: 4 },
  });
});

test('folderName follows the designer: lower case, runs of other characters to -, at most 31, else pack', () => {
  assert.equal(folderName('SLICK'), 'slick');
  assert.equal(folderName('COSMIC MUFFIN'), 'cosmic-muffin');
  assert.equal(folderName('  --Ember!! Two--  '), 'ember-two');
  assert.equal(folderName('!!!'), 'pack');
  assert.equal(folderName(''), 'pack');
  assert.equal(folderName('a'.repeat(30) + ' b'), 'a'.repeat(30));
  assert.equal(folderName('x'.repeat(40)), 'x'.repeat(31));
});

test('accepts both zip shapes', () => {
  const names = SLICK.map((f) => f.name).sort();
  const shapes = [
    zip(SLICK),                                                                       // the 2.0 editor: files at the root
    zip(under('slick/', SLICK)),                                                      // re-zipped under one folder
    zip([{ name: 'slick/', data: new Uint8Array(0) }, { name: 'slick/screens/', data: new Uint8Array(0) }, { name: 'slick/sets/', data: new Uint8Array(0) },
      ...under('slick/', SLICK).map((f) => ({ ...f, deflate: true }))]),             // with folder entries, deflated
  ];
  for (const z of shapes) {
    const r = readZip(z);
    assert.equal(r.ok, true, r.error);
    assert.equal(r.format, 2);
    assert.equal(r.folder, 'slick');
    assert.deepEqual(sortedNames(r), names);
    for (const f of r.files) assert.deepEqual([...f.data], [...SLICK.find((s) => s.name === f.name).data], f.name);
  }
});

test('the folder comes from the name in theme.json, never from the zip\'s top folder', () => {
  const r = readZip(zip(under('my-download-3/', SLICK)));
  assert.equal(r.ok, true, r.error);
  assert.equal(r.folder, 'slick');
});

test('a 2.0 zip is refused, with one plain line, for each thing outside the format', () => {
  const art = (n) => new Uint8Array(n).fill(1);
  const cases = [
    [withFile('screens/a/b.json', text('{}')), /screens\/a\/b\.json.*not part of a 2\.0 theme/],
    [withFile('music/x.mp3', text('x')), /music\/x\.mp3.*not part of a 2\.0 theme/],
    [zip([...SLICK, { name: 'music/', data: new Uint8Array(0) }]), /music.*not part of a 2\.0 theme/],
    [zip([...SLICK, { name: 'art/big.art', data: art(196609), deflate: true }]), /art\/big\.art is too big: 196609 bytes, and the limit is 196608/],
    [zip([...SLICK, ...Array.from({ length: 65 - SLICK.length }, (_, i) => ({ name: 'art/a' + i + '.art', data: art(4) }))]), /too many/i],
    [withFile('../theme.json', text('{}')), /not allowed/],
    [withFile('screens/../theme.json', text('{}')), /not allowed/],
    [withFile('/screens/x.json', text('{}')), /not allowed/],
    [zip([...SLICK, { name: 'art/l.art', data: text('/etc/passwd'), attr: (0o120777 << 16) >>> 0 }]), /link/i],
    [zip([...under('slick/', SLICK), { name: 'other/screens/scan.json', data: text('{}') }]), /one folder/i],
    [zip([...under('slick/', SLICK), { name: 'stray.txt', data: text('x') }]), /outside the theme folder/i],
    [withFile('emblem.bin', art(5)), /emblem\.bin.*older theme format/],
    [withFile('screens/scan.json', text('{}')), /twice/],
    [zip([...SLICK, ...['a', 'b', 'c', 'd'].map((n) => ({ name: 'video/' + n + '.vid', data: art(393216), deflate: true })), { name: 'art/z.art', data: art(196608), deflate: true }]),
      /too big when unpacked; the limit is 1638400 bytes/],
    [zip([...SLICK, ...['a', 'b', 'c', 'd', 'e'].map((n) => ({ name: 'fonts/' + n + '.fnt', data: art(4) }))]), /too many files in fonts \(5\); the limit is 4/],
    [zip(SLICK.map((f) => (f.name === 'theme.json' ? { ...f, data: text('{"format":2,"name":"SLICK","pad":"' + ' '.repeat(8200) + '"}') } : f))), /theme\.json is too big/],
    [zip(SLICK.map((f) => (f.name === 'theme.json' ? { ...f, data: text('{"format":2}') } : f))), /no readable name/],
  ];
  for (const [z, re] of cases) assert.match(oneLine(readZip(z)), re);
});

test('a v1 zip still gives the old result', () => {
  const emblem = new Uint8Array([1, 2, 3, 4, 5]), vid = new Uint8Array(5000).fill(7);
  assert.deepEqual(readZip(zip([{ name: 'ember/theme.json', data: THEME }, { name: 'ember/emblem.bin', data: emblem }])),
    { ok: true, format: 1, folder: 'ember', files: [{ name: 'theme.json', data: THEME }, { name: 'emblem.bin', data: emblem }] });
  assert.deepEqual(readZip(zip([{ name: 'ember/', data: new Uint8Array(0) }, { name: 'ember/theme.json', data: THEME, deflate: true }, { name: 'ember/radar.vid', data: vid, deflate: true }])),
    { ok: true, format: 1, folder: 'ember', files: [{ name: 'theme.json', data: THEME }, { name: 'radar.vid', data: vid }] });
  // A v1 theme.json at the root is still the v1 refusal, and 2.0 names in a v1 pack are still not theme files.
  assert.match(readZip(zip([{ name: 'theme.json', data: THEME }])).error, /inside one theme folder/);
  assert.match(readZip(zip([{ name: 'ember/theme.json', data: THEME }, { name: 'ember/screens/scan.json', data: THEME }])).error, /not allowed/);
});

test('a 2.0 zip with a device name (CON, nul, COM1...) as the theme folder or a file name is refused in one plain line', () => {
  const named = (n) => zip(SLICK.map((f) => (f.name === 'theme.json' ? { ...f, data: text('{"format":2,"name":"' + n + '"}') } : f)));
  for (const n of ['CON', 'con', 'Prn', 'AUX', 'nul', 'COM1', 'com9', 'LPT5']) {
    const e = oneLine(readZip(named(n)));
    assert.match(e, /Windows|reserved|device/i, n);
    assert.ok(e.length <= 200, e.length + '');
  }
  assert.equal(readZip(named('COM10')).ok, true);
  for (const p of ['art/nul.art', 'fonts/com1.fnt', 'video/lpt9.vid', 'screens/aux.json', 'sets/prn.json']) {
    const e = oneLine(readZip(withFile(p, text('x'))));
    assert.match(e, /Windows|reserved|device/i, p);
    assert.ok(e.length <= 200, e.length + '');
  }
});
