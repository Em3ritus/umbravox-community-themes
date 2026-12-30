// Read a submitted theme zip. The zip comes from a stranger, so this accepts exactly two shapes and refuses the rest.
// v1: one folder whose name the device would accept, holding only theme.json, emblem.bin, radar.vid and alert.snd.
// 2.0 (a theme.json with "format": 2, at the root or under one top folder): theme.json and the screens, sets, art,
// fonts and video files the format names, within its caps. Stored or deflated only. Nothing is written to disk here;
// the caller gets bytes.
import zlib from 'node:zlib';

export const LIMITS = { zipBytes: 2097152, entries: 5, totalBytes: 2097152 };
export const PACK_FILES = ['theme.json', 'emblem.bin', 'radar.vid', 'alert.snd'];
export const FOLDER_RE = /^[A-Za-z0-9_-]{1,31}$/;

// The 2.0 file names: the same text as the firmware designer's web/designer/js/share.js. Keep the two identical.
export const V2_PATH_RE = /^(theme\.json|(screens|sets)\/[a-z0-9_]{1,15}\.json|art\/[a-z0-9_-]{1,19}\.art|fonts\/[a-z0-9_-]{1,19}\.fnt|video\/[a-z0-9_-]{1,19}\.vid)$/;
// sizes: the most bytes one file of each kind may hold; counts: the most files in each folder. Kinds are folder names.
export const V2_LIMITS = {
  zipBytes: 2097152, totalBytes: 1638400, files: 64,
  sizes: { theme: 8192, screens: 16384, sets: 16384, art: 196608, fonts: 12800, video: 393216 },
  counts: { screens: 32, sets: 4, art: 16, fonts: 4, video: 4 },
};
const V2_DIRS = Object.keys(V2_LIMITS.counts);

// A folder name the device accepts, derived from the theme name: the firmware designer's rule (js/pack.js folderName).
export function folderName(name) {
  const f = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 31).replace(/-+$/, '');
  return f || 'pack';
}

// The device's built-in palettes in firmware order (ui/palette.h ThemeId): the options of the form's dropdown, and the numbers in
// submission.json, meta.json and index.json. The same list is in the firmware's tools/v2-preview.mjs and web/designer/js/share.js.
export const PALETTES = ['UMBRAVOX', 'BAPH0MAU5', 'COSMIC MUFFIN', 'SLICK', 'EMBER', 'SKULD', 'GLACIER', 'OBSIDIAN', 'CYBER', 'ULTRAVIOLET', 'GRIMOIRE'];
export const paletteOk = (n) => Number.isInteger(n) && n >= 0 && n < PALETTES.length;

// Names Windows treats as devices (the firmware's dosReserved in device/sdcmd.h): a folder or file with one cannot be opened on a PC.
export const DOS_RESERVED_RE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;
const DEVICE_NAME = (what) => what + ' is a name Windows reserves for a device, so a PC could not open it. Pick another name.';

let table = null;
function crc32(data) {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < data.length; i++) c = table[(c ^ data[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// The parsed theme.json (UTF-8, a leading byte order mark dropped), or null when it is not JSON.
export function themeJson(bytes) {
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch (e) { return null; }
}
// The theme's own name: the "name" inside theme.json. The gallery lists a theme under this name, so every check on
// names uses it, never the name typed into the form. -> the name, or null when there is none to read.
export function themeName(bytes) {
  try {
    const t = themeJson(bytes);
    const n = t && typeof t === 'object' && !Array.isArray(t) && typeof t.name === 'string' ? t.name.trim() : '';
    return n && n.length <= 60 && !/[\u0000-\u001f\u007f]/.test(n) ? n : null;
  } catch (e) { return null; }
}

const no = (error) => ({ ok: false, error });
const DAMAGED = 'The zip is damaged or is not a plain zip file.';
const NO_NAME = 'The theme.json in the zip has no readable name, so the device would skip this theme. Save the theme from the designer again.';

// The end record is the last 22 bytes plus a comment whose stated length must reach the end of the file exactly.
// -> {count, cdSize, cdOff, end} | {error}
function readEnd(bytes, dv) {
  let end = -1;
  for (let i = bytes.length - 22; i >= 0 && i >= bytes.length - 22 - 65535; i--) {
    if (dv.getUint32(i, true) === 0x06054b50 && i + 22 + dv.getUint16(i + 20, true) === bytes.length) { end = i; break; }
  }
  if (end < 0) return { error: DAMAGED };
  const count = dv.getUint16(end + 10, true), cdSize = dv.getUint32(end + 12, true), cdOff = dv.getUint32(end + 16, true);
  if (dv.getUint16(end + 4, true) !== 0 || dv.getUint16(end + 6, true) !== 0 || dv.getUint16(end + 8, true) !== count) return { error: DAMAGED };
  if (count === 0xFFFF || cdOff === 0xFFFFFFFF || cdSize === 0xFFFFFFFF) return { error: DAMAGED };          // zip64
  return { count, cdSize, cdOff, end };
}
const cdOutside = (z) => z.cdOff + z.cdSize > z.end || z.cdOff + z.cdSize < z.cdOff;

// One central directory record at p. -> {e, next} | {error}
function readEntry(bytes, dv, p, z, dec) {
  if (p + 46 > z.cdOff + z.cdSize || dv.getUint32(p, true) !== 0x02014b50) return { error: DAMAGED };
  const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
  const e = {
    flags: dv.getUint16(p + 8, true), method: dv.getUint16(p + 10, true), crc: dv.getUint32(p + 16, true),
    csize: dv.getUint32(p + 20, true), usize: dv.getUint32(p + 24, true),
    madeBy: dv.getUint16(p + 4, true) >> 8, attr: dv.getUint32(p + 38, true), lho: dv.getUint32(p + 42, true),
  };
  if (p + 46 + nameLen + extraLen + commentLen > z.cdOff + z.cdSize) return { error: DAMAGED };
  try { e.name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen)); } catch (err) { return { error: 'A file name in the zip is not readable text.' }; }
  return { e, next: p + 46 + nameLen + extraLen + commentLen };
}

// What every format refuses in an entry: encryption, links, and names that could leave the folder.
// -> {isDir, segs} | {error}
function checkEntry(e) {
  const name = e.name;
  if (e.flags & 0x0001) return { error: 'The zip is encrypted. Zip the theme folder without a password.' };
  if (e.madeBy === 3 && ((e.attr >>> 16) & 0o170000) === 0o120000) return { error: 'The zip holds a link, not a file. A theme is plain files only.' };
  if (name.includes('\\') || name.includes('\0') || name.startsWith('/') || /^[A-Za-z]:/.test(name)) return { error: 'A name in the zip is not allowed: ' + JSON.stringify(name) + '.' };
  const isDir = name.endsWith('/');
  const segs = (isDir ? name.slice(0, -1) : name).split('/');
  if (segs.some((s) => s === '' || s === '.' || s === '..')) return { error: 'A name in the zip is not allowed: ' + JSON.stringify(name) + '.' };
  return { isDir, segs };
}

// The entry's bytes, checked against its stated size and checksum. The caller has already checked the method and
// that usize is within its limit. label names the file in a refusal. -> {data} | {error}
function unpack(bytes, dv, e, cdOff, label) {
  const { method, csize, usize, lho, crc } = e;
  if (method === 0 && csize !== usize) return { error: DAMAGED };
  if (lho + 30 > cdOff || dv.getUint32(lho, true) !== 0x04034b50) return { error: DAMAGED };
  const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
  if (start + csize > cdOff || start + csize < start) return { error: DAMAGED };
  const body = bytes.subarray(start, start + csize);
  let data;
  if (method === 0) data = new Uint8Array(body);
  else {
    // maxOutputLength makes zlib stop, and throw, as soon as the output would pass the declared size.
    try { data = new Uint8Array(zlib.inflateRawSync(body, { maxOutputLength: Math.max(usize, 1) })); }
    catch (err) { return { error: label + ' does not unpack to the size the zip states for it.' }; }
  }
  if (data.length !== usize) return { error: label + ' does not unpack to the size the zip states for it.' };
  if (crc32(data) !== crc) return { error: label + ' fails its checksum; the zip is damaged.' };
  return { data };
}

// Is this a 2.0 zip? Looks for theme.json at the root, else under one top folder, and reads it. Never refuses: anything
// it cannot read is left to the v1 rules, so v1 zips get exactly the answers they always did.
// -> {prefix: '' | '<top>/'} for a 2.0 zip | null for v1
const SNIFF_BYTES = 65536;
function findV2(bytes, dv, z) {
  if (z.count === 0 || cdOutside(z)) return null;
  const dec = new TextDecoder('utf-8', { fatal: true });
  let atRoot = null, inFolder = null, p = z.cdOff;
  for (let n = 0; n < z.count; n++) {
    const r = readEntry(bytes, dv, p, z, dec);
    if (r.error) return null;
    p = r.next;
    const m = /^([^/]*)\/theme\.json$/.exec(r.e.name);
    if (r.e.name === 'theme.json') atRoot ??= r.e;
    else if (m && m[1] !== '' && m[1] !== '.' && m[1] !== '..') inFolder ??= { e: r.e, prefix: m[1] + '/' };
  }
  const found = atRoot ? { e: atRoot, prefix: '' } : inFolder;
  if (!found) return null;
  const e = found.e;
  if ((e.flags & 0x0001) || (e.method !== 0 && e.method !== 8) || e.usize > SNIFF_BYTES || e.csize === 0xFFFFFFFF) return null;
  const u = unpack(bytes, dv, e, z.cdOff, 'theme.json');
  if (u.error) return null;
  try {
    const t = JSON.parse(dec.decode(u.data));
    return t && typeof t === 'object' && !Array.isArray(t) && t.format === 2 ? { prefix: found.prefix } : null;
  } catch (err) { return null; }
}

// -> {ok:true, format:1|2, folder, files:[{name, data}]} | {ok:false, error}
//   v1: names are the pack file names. 2.0: names are paths inside the theme ('screens/scan.json'), and folder is
//   folderName(the name in theme.json), never the zip's own folder.
export function readZip(bytes, limits = LIMITS, v2 = V2_LIMITS) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22) return no('That file is not a zip.');
  if (bytes.length > limits.zipBytes) return no('The zip is too big: ' + bytes.length + ' bytes, and the limit is ' + limits.zipBytes + '.');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (dv.getUint32(0, true) !== 0x04034b50) return no('That file is not a zip.');
  const z = readEnd(bytes, dv);
  if (z.error) return no(z.error);
  const found = findV2(bytes, dv, z);
  return found ? readV2(bytes, dv, z, found.prefix, v2) : readV1(bytes, dv, z, limits);
}

function readV1(bytes, dv, z, limits) {
  const { count, cdSize, cdOff } = z;
  if (count === 0) return no('The zip is empty.');
  if (count > limits.entries) return no('The zip has too many entries (' + count + '). A theme is one folder with at most four files.');
  if (cdOutside(z)) return no(DAMAGED);

  const dec = new TextDecoder('utf-8', { fatal: true });
  let folder = null, total = 0, p = cdOff;
  const files = [], seen = new Set();
  for (let n = 0; n < count; n++) {
    const r = readEntry(bytes, dv, p, z, dec);
    if (r.error) return no(r.error);
    const e = r.e, name = e.name, { method, csize, usize } = e;
    p = r.next;

    const c = checkEntry(e);
    if (c.error) return no(c.error);
    const { isDir, segs } = c;
    if (segs.length > 2 || (isDir && segs.length !== 1)) return no('A name in the zip is not allowed: ' + JSON.stringify(name) + '. A theme is one folder with its files directly inside.');
    if (!isDir && segs.length === 1) return no('The files must be inside one theme folder, as the designer zips them.');
    if (!FOLDER_RE.test(segs[0])) return no('The theme folder name ' + JSON.stringify(segs[0]) + ' is not allowed. Use letters, digits, - and _ only, 31 characters at most.');
    if (folder !== null && folder !== segs[0]) return no('The zip must hold exactly one folder; it has ' + JSON.stringify(folder) + ' and ' + JSON.stringify(segs[0]) + '.');
    folder = segs[0];
    if (isDir) { if (usize !== 0 || csize > 2) return no(DAMAGED); continue; }

    const base = segs[1];
    if (!PACK_FILES.includes(base)) return no(JSON.stringify(base) + ' is not a theme file. A theme holds only ' + PACK_FILES.join(', ') + '.');
    if (seen.has(base)) return no(base + ' is in the zip twice.');
    seen.add(base);
    if (method !== 0 && method !== 8) return no(base + ' uses a compression method that is not supported. Zip the folder the ordinary way.');
    if (csize === 0xFFFFFFFF || usize === 0xFFFFFFFF) return no(DAMAGED);
    total += usize;
    if (usize > limits.totalBytes || total > limits.totalBytes) return no('The theme is too big when unpacked; the limit is ' + limits.totalBytes + ' bytes.');
    const u = unpack(bytes, dv, e, cdOff, base);
    if (u.error) return no(u.error);
    files.push({ name: base, data: u.data });
  }
  if (p !== cdOff + cdSize) return no(DAMAGED);
  if (!seen.has('theme.json')) return no('The zip has no theme.json, so it is not a theme.');
  files.sort((a, b) => PACK_FILES.indexOf(a.name) - PACK_FILES.indexOf(b.name));
  return { ok: true, format: 1, folder, files };
}

// prefix: '' when the files are at the zip's root, else '<top folder>/'. Every path is checked relative to it.
function readV2(bytes, dv, z, prefix, L) {
  const { count, cdSize, cdOff } = z;
  if (bytes.length > L.zipBytes) return no('The zip is too big: ' + bytes.length + ' bytes, and the limit is ' + L.zipBytes + '.');
  // Folder entries do not count against the file limit, but at most the top folder and the five known ones are allowed.
  if (count > L.files + V2_DIRS.length + 1) return no('The zip has too many entries (' + count + '). A 2.0 theme holds at most ' + L.files + ' files.');
  const top = prefix.slice(0, -1);
  const dec = new TextDecoder('utf-8', { fatal: true });
  let total = 0, nfiles = 0, p = cdOff;
  const files = [], seen = new Set(), perDir = {};
  for (let n = 0; n < count; n++) {
    const r = readEntry(bytes, dv, p, z, dec);
    if (r.error) return no(r.error);
    const e = r.e, name = e.name, { method, csize, usize } = e;
    p = r.next;

    const c = checkEntry(e);
    if (c.error) return no(c.error);
    if (c.isDir && (usize !== 0 || csize > 2)) return no(DAMAGED);
    if (prefix && name === prefix) continue;                   // the top folder's own entry
    if (prefix && !name.startsWith(prefix)) {
      if (c.segs.length === 1 && !c.isDir) return no(JSON.stringify(name) + ' is outside the theme folder ' + JSON.stringify(top) + '. Put every file of the theme inside that one folder.');
      return no('The zip must hold exactly one folder; it has ' + JSON.stringify(top) + ' and ' + JSON.stringify(c.segs[0]) + '.');
    }
    const rel = name.slice(prefix.length);
    if (c.isDir) {
      if (!V2_DIRS.includes(rel.slice(0, -1))) return no('The folder ' + JSON.stringify(rel.slice(0, -1)) + ' is not part of a 2.0 theme. A 2.0 theme holds only theme.json and the folders ' + V2_DIRS.join(', ') + '.');
      continue;
    }

    if (++nfiles > L.files) return no('The zip has too many files. A 2.0 theme holds at most ' + L.files + '.');
    if (!V2_PATH_RE.test(rel)) {
      if (PACK_FILES.includes(rel)) return no(rel + ' is a file of the older theme format; a 2.0 theme does not use it. Save the theme from the 2.0 designer again.');
      return no(JSON.stringify(rel) + ' is not part of a 2.0 theme. A 2.0 theme holds only theme.json and files in ' + V2_DIRS.join(', ') + ', named as the designer names them.');
    }
    const base = rel.slice(rel.lastIndexOf('/') + 1).replace(/\.[^.]*$/, '');
    if (DOS_RESERVED_RE.test(base)) return no(DEVICE_NAME(rel));
    if (seen.has(rel)) return no(rel + ' is in the zip twice.');
    seen.add(rel);
    const kind = rel === 'theme.json' ? 'theme' : rel.slice(0, rel.indexOf('/'));
    if (kind !== 'theme') {
      perDir[kind] = (perDir[kind] || 0) + 1;
      if (perDir[kind] > L.counts[kind]) return no('The theme has too many files in ' + kind + ' (' + perDir[kind] + '); the limit is ' + L.counts[kind] + '.');
    }
    if (method !== 0 && method !== 8) return no(rel + ' uses a compression method that is not supported. Zip the theme the ordinary way.');
    if (csize === 0xFFFFFFFF || usize === 0xFFFFFFFF) return no(DAMAGED);
    if (usize > L.sizes[kind]) return no(rel + ' is too big: ' + usize + ' bytes, and the limit is ' + L.sizes[kind] + '.');
    total += usize;
    if (total > L.totalBytes) return no('The theme is too big when unpacked; the limit is ' + L.totalBytes + ' bytes.');
    const u = unpack(bytes, dv, e, cdOff, rel);
    if (u.error) return no(u.error);
    files.push({ name: rel, data: u.data });
  }
  if (p !== cdOff + cdSize) return no(DAMAGED);
  const tj = files.find((f) => f.name === 'theme.json');
  if (!tj) return no('The zip has no theme.json, so it is not a theme.');
  const name = themeName(tj.data);
  if (!name) return no(NO_NAME);
  files.sort((a, b) => (a.name === 'theme.json' ? -1 : b.name === 'theme.json' ? 1 : a.name < b.name ? -1 : 1));
  const folder = folderName(name);
  if (DOS_RESERVED_RE.test(folder)) return no(DEVICE_NAME('The theme name ' + JSON.stringify(name.slice(0, 40))));
  return { ok: true, format: 2, folder, files };
}
