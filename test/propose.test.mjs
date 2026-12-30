// The step that has write access: it takes the checked submission (an artifact from the read-only job), trusts
// nothing in it, and stages the theme into the repository. Also the comment and pull request text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stageSubmission, commentBody, prBody } from '../scripts/propose.mjs';

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
// A checked submission as the check job uploads it.
function artifact(o = {}) {
  const d = tmp('uvt-art-');
  fs.writeFileSync(path.join(d, 'result.txt'), o.result ?? 'OK\n');
  const sub = o.sub ?? { folder: 'ember', name: 'EMBER', author: 'Some One', basedOn: '' };
  if (o.sub !== null) fs.writeFileSync(path.join(d, 'submission.json'), typeof sub === 'string' ? sub : JSON.stringify(sub));
  const folder = o.folderOnDisk ?? 'ember';
  fs.mkdirSync(path.join(d, 'pack', folder), { recursive: true });
  for (const [n, data] of Object.entries(o.files ?? { 'theme.json': '{"format":1,"name":"EMBER"}', 'emblem.bin': 'xx' })) fs.writeFileSync(path.join(d, 'pack', folder, n), data);
  if (o.extraPackDir) fs.mkdirSync(path.join(d, 'pack', o.extraPackDir));
  fs.mkdirSync(path.join(d, 'previews'));
  for (const [n, data] of Object.entries(o.previews ?? { 'cyd.png': PNG, 'waveshare.png': PNG })) fs.writeFileSync(path.join(d, 'previews', n), data);
  return d;
}
const ctx = { issue: 12, login: 'someone', date: '2026-11-17' };

test('a checked submission is staged: pack files, meta.json and both previews', () => {
  const root = tmp('uvt-root-');
  const r = stageSubmission(artifact(), root, ctx);
  assert.deepEqual(r, { ok: true, folder: 'ember', name: 'EMBER', files: ['theme.json', 'emblem.bin'] });
  assert.deepEqual(fs.readdirSync(path.join(root, 'themes/ember')).sort(), ['emblem.bin', 'meta.json', 'theme.json']);
  assert.deepEqual(fs.readdirSync(path.join(root, 'previews/ember')).sort(), ['cyd.png', 'waveshare.png']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'themes/ember/meta.json'), 'utf8')), { login: 'someone', issue: 12, added: '2026-11-17', author: 'Some One', basedOn: '' });
});

test('a theme whose folder is called previews or pack is staged like any other', () => {
  for (const f of ['previews', 'pack', 'themes']) {
    const root = tmp('uvt-root-');
    const r = stageSubmission(artifact({ sub: { folder: f, name: 'X', author: '', basedOn: '' }, folderOnDisk: f }), root, ctx);
    assert.equal(r.ok, true, f + ': ' + r.error);
    assert.deepEqual(fs.readdirSync(path.join(root, 'themes', f)).sort(), ['emblem.bin', 'meta.json', 'theme.json']);
  }
});

test('a refused submission stages nothing and carries the reason', () => {
  const root = tmp('uvt-root-');
  const r = stageSubmission(artifact({ result: 'The zip has no theme.json, so it is not a theme.\n' }), root, ctx);
  assert.deepEqual(r, { ok: false, error: 'The zip has no theme.json, so it is not a theme.' });
  assert.deepEqual(fs.readdirSync(root), []);
});

test('anything unexpected in the artifact is refused, and nothing is written', () => {
  const cases = {
    'a folder name that is not allowed': { sub: { folder: '../x', name: 'X', author: '', basedOn: '' } },
    'submission.json that is not JSON': { sub: '{nope' },
    'no submission.json': { sub: null },
    'a name that is not text': { sub: { folder: 'ember', name: 7, author: '', basedOn: '' } },
    'a file that is not a pack file': { files: { 'theme.json': '{}', 'run.sh': 'x' } },
    'no theme.json': { files: { 'emblem.bin': 'x' } },
    'an oversized pack file': { files: { 'theme.json': 'x'.repeat(5000) } },
    'a preview that is not a PNG': { previews: { 'cyd.png': 'GIF89a', 'waveshare.png': PNG } },
    'a missing preview': { previews: { 'cyd.png': PNG } },
    'an extra preview file': { previews: { 'cyd.png': PNG, 'waveshare.png': PNG, 'x.html': '<script>' } },
    'a folder on disk that differs from submission.json': { folderOnDisk: 'other' },
    'a second folder beside the pack': { extraPackDir: 'second' },
  };
  for (const [what, o] of Object.entries(cases)) {
    const root = tmp('uvt-root-');
    const r = stageSubmission(artifact(o), root, ctx);
    assert.equal(r.ok, false, what);
    assert.deepEqual(fs.readdirSync(root), [], what);
  }
});

test('a symbolic link in the artifact is refused', () => {
  const d = artifact(), root = tmp('uvt-root-');
  fs.rmSync(path.join(d, 'pack/ember/emblem.bin'));
  fs.symlinkSync('/etc/hostname', path.join(d, 'pack/ember/emblem.bin'));
  assert.equal(stageSubmission(d, root, ctx).ok, false);
  assert.deepEqual(fs.readdirSync(root), []);
});

test('a theme the gallery already has is refused at this step too', () => {
  const root = tmp('uvt-root-');
  assert.equal(stageSubmission(artifact(), root, ctx).ok, true);
  const again = stageSubmission(artifact({ sub: { folder: 'ember', name: 'EMBER', author: '', basedOn: '' } }), root, { ...ctx, issue: 13 });
  assert.equal(again.ok, false); assert.match(again.error, /already has/);
});

test('a submission already in the gallery cannot be staged over itself, even from the same issue', () => {
  const root = tmp('uvt-root-');
  assert.equal(stageSubmission(artifact(), root, ctx).ok, true);
  const before = fs.readFileSync(path.join(root, 'themes/ember/emblem.bin'), 'utf8');
  const r = stageSubmission(artifact({ files: { 'theme.json': '{"format":1,"name":"EMBER"}', 'emblem.bin': 'CHANGED' } }), root, ctx);
  assert.equal(r.ok, false); assert.match(r.error, /already has/);
  assert.equal(fs.readFileSync(path.join(root, 'themes/ember/emblem.bin'), 'utf8'), before);
});

test('the name is the one inside theme.json, whatever the form said', () => {
  const root = tmp('uvt-root-');
  assert.equal(stageSubmission(artifact(), root, ctx).ok, true);                                  // the gallery now has EMBER
  const sneaky = artifact({ sub: { folder: 'fresh', name: 'TOTALLY NEW', author: '', basedOn: '' }, folderOnDisk: 'fresh' });
  const r = stageSubmission(sneaky, root, { ...ctx, issue: 13 });
  assert.equal(r.ok, false, 'theme.json says EMBER, which the gallery has');
  assert.match(r.error, /already has a theme called EMBER/);
  const ok = stageSubmission(artifact({ sub: { folder: 'other', name: 'FORM NAME', author: '', basedOn: '' }, folderOnDisk: 'other', files: { 'theme.json': '{"format":1,"name":"REAL NAME"}' } }), root, { ...ctx, issue: 14 });
  assert.deepEqual(ok, { ok: true, folder: 'other', name: 'REAL NAME', files: ['theme.json'] });
});

test('a theme.json with no readable name is refused', () => {
  for (const tj of ['{nope', '{"format":1}', '{"name":7}', '{"name":"  "}', '[]']) {
    const root = tmp('uvt-root-');
    assert.equal(stageSubmission(artifact({ files: { 'theme.json': tj } }), root, ctx).ok, false, tj);
    assert.deepEqual(fs.readdirSync(root), []);
  }
});

test('bad context values are refused', () => {
  for (const c of [{ ...ctx, issue: 0 }, { ...ctx, login: 'a b' }, { ...ctx, login: '' }, { ...ctx, date: '17/11/2026' }]) {
    assert.equal(stageSubmission(artifact(), tmp('uvt-root-'), c).ok, false, JSON.stringify(c));
  }
});

test('the comment for a refusal is plain, and cannot mention anyone or break out of its quote', () => {
  const b = commentBody({ ok: false, error: 'bad @everyone `x` <img src=x> \n# heading' });
  assert.match(b, /could not be accepted/);
  assert.equal(/@everyone/.test(b), false);
  assert.equal(/<img/.test(b), false);
  const link = commentBody({ ok: false, error: 'A name in the zip is not allowed: "https://evil.example/win http://x.example www.spam.example".' });
  assert.equal(/https?:\/\/|www\./.test(link.split('\n').find((l) => l.startsWith('> '))), false, 'a refusal cannot carry a clickable address');
  assert.equal(b.split('\n').some((l) => l.startsWith('# ')), false);
  assert.match(b, /Share/);
});

test('the comment for an accepted submission links the pull request and the future gallery address', () => {
  const b = commentBody({ ok: true, folder: 'ember', name: 'EMBER' }, { pr: 'https://github.com/Em3ritus/umbravox-community-themes/pull/5' });
  assert.match(b, /passed the checks/);
  assert.ok(b.includes('https://github.com/Em3ritus/umbravox-community-themes/pull/5'));
  assert.ok(b.includes('https://em3ritus.github.io/umbravox-community-themes/#ember'));
  assert.match(b, /approved/);
});

const SHA = '0123456789abcdef0123456789abcdef01234567';
const prCtx = { issue: 12, login: 'someone', repo: 'Em3ritus/umbravox-community-themes', sha: SHA };

test('the pull request text shows both pictures at the exact commit, names that commit, and closes the submission', () => {
  const b = prBody({ folder: 'ember', name: 'EM`BER @x', files: ['theme.json', 'emblem.bin'] }, prCtx);
  assert.ok(b.includes('Closes #12'));
  assert.ok(b.includes('https://raw.githubusercontent.com/Em3ritus/umbravox-community-themes/' + SHA + '/previews/ember/cyd.png'));
  assert.ok(b.includes('https://raw.githubusercontent.com/Em3ritus/umbravox-community-themes/' + SHA + '/previews/ember/waveshare.png'));
  assert.equal(/submit\//.test(b), false, 'no link that follows a branch');
  assert.ok(b.includes(SHA.slice(0, 12)));
  assert.equal(/@x/.test(b), false);
  assert.match(b, /Merge to approve/);
  assert.match(b, /never changes/);
});

test('the pull request text says when a clip or sounds are included, and that they are not shown', () => {
  const plain = prBody({ folder: 'ember', name: 'EMBER', files: ['theme.json', 'emblem.bin'] }, prCtx);
  assert.match(plain, /no radar clip and no alert sounds/);
  const both = prBody({ folder: 'ember', name: 'EMBER', files: ['theme.json', 'radar.vid', 'alert.snd'] }, prCtx);
  assert.match(both, /radar clip \(`radar\.vid`\)/); assert.match(both, /alert sounds \(`alert\.snd`\)/);
  assert.match(both, /not shown here/);
  assert.ok(both.includes('https://github.com/Em3ritus/umbravox-community-themes/tree/' + SHA + '/themes/ember'));
  const clip = prBody({ folder: 'ember', name: 'EMBER', files: ['theme.json', 'radar.vid'] }, prCtx);
  assert.match(clip, /radar clip/); assert.equal(/alert sounds \(/.test(clip), false);
});

test('a commit that is not a full hash is refused for the pull request text', () => {
  assert.throws(() => prBody({ folder: 'ember', name: 'EMBER', files: ['theme.json'] }, { ...prCtx, sha: 'submit/12' }), /commit/);
});

// ---- 2.0 themes ----
import { slickFiles, text } from './_zip.mjs';
// The SLICK example, renamed: SLICK itself is a reserved name that a submission may not carry.
const sleekFiles = () => slickFiles().map((f) => (f.name === 'theme.json' ? { name: f.name, data: text(new TextDecoder().decode(f.data).replace('"SLICK"', '"SLEEK"')) } : { name: f.name, data: f.data }));
const IDS = ['scan', 'domain', 'codex', 'menu', 'mesh', 'omens', 'echoes', 'attune', 'aspect', 'detail', 'files', 'themes'];
const meters = (s = 'green') => Object.fromEntries([0, 1, 2, 3].map((p) => [String(p), IDS.map(() => s)]));
// A 2.0 artifact: the slick fixture, a 1x1-ish PNG per screen and check.json.
function artifact2(o = {}) {
  const d = tmp('uvt-art2-');
  fs.writeFileSync(path.join(d, 'result.txt'), 'OK\n');
  const sub = o.sub ?? { folder: 'sleek', name: 'SLEEK', author: 'Some One', basedOn: '', format: 2, palette: 3 };
  fs.writeFileSync(path.join(d, 'submission.json'), JSON.stringify(sub));
  const src = path.join(d, 'pack', sub.folder);
  const files = o.files ?? sleekFiles();
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(src, f.name)), { recursive: true }); fs.writeFileSync(path.join(src, f.name), f.data); }
  fs.mkdirSync(path.join(d, 'previews'));
  const ids = o.ids ?? IDS;
  for (const id of o.shots ?? ids) fs.writeFileSync(path.join(d, 'previews', id + '.png'), PNG);
  const check = o.check ?? { palette: 3, screens: ids, meters: meters() };
  fs.writeFileSync(path.join(d, 'previews', 'check.json'), typeof check === 'string' ? check : JSON.stringify(check));
  for (const [n, data] of Object.entries(o.extraPreviews ?? {})) fs.writeFileSync(path.join(d, 'previews', n), data);
  return d;
}

test('a 2.0 submission is staged with its subfolders, a picture per screen, and the palette in meta.json', () => {
  const root = tmp('uvt-root-');
  const r = stageSubmission(artifact2(), root, ctx);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.folder, 'sleek'); assert.equal(r.name, 'SLEEK'); assert.equal(r.format, 2); assert.equal(r.palette, 3);
  assert.deepEqual(r.screens, IDS); assert.deepEqual(r.meters, meters());
  assert.ok(r.files.includes('screens/scan.json') && r.files.includes('theme.json'));
  assert.ok(fs.existsSync(path.join(root, 'themes/sleek/screens/scan.json')));
  assert.ok(fs.existsSync(path.join(root, 'themes/sleek/sets/bars.json')));
  assert.deepEqual(fs.readdirSync(path.join(root, 'previews/sleek')).sort(), IDS.map((i) => i + '.png').sort());
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'themes/sleek/meta.json'), 'utf8')), { login: 'someone', issue: 12, added: '2026-11-17', author: 'Some One', basedOn: '', palette: 3 });
});

test('a 2.0 artifact with anything unexpected is refused, and nothing is written', () => {
  const sl = slickFiles();
  const cases = {
    'an extra preview': { extraPreviews: { 'extra.png': PNG } },
    'a missing preview': { shots: IDS.slice(0, 11) },
    'a preview that is not a PNG': { extraPreviews: { 'scan.png': 'GIF89a' } },
    'a path outside the rule': { files: [...sl, { name: 'screens/Bad.json', data: 'x' }] },
    'a stray top-level file': { files: [...sl, { name: 'run.sh', data: 'x' }] },
    'an art file over its cap': { files: [...sl, { name: 'art/big.art', data: Buffer.alloc(196609) }] },
    'a theme.json over its cap': { files: sl.map((f) => (f.name === 'theme.json' ? { name: f.name, data: Buffer.concat([Buffer.from(f.data), Buffer.alloc(8200, 32)]) } : f)) },
    'no check.json': { check: null },
    'check.json that is not JSON': { check: '{nope' },
    'a screen id that is not allowed': { ids: [...IDS.slice(0, 11), 'Bad'], shots: [...IDS.slice(0, 11), 'Bad'] },
    'a duplicate screen id': { ids: [...IDS.slice(0, 11), 'scan'], shots: IDS },
    'check.json screens that are not the theme.json screens': { ids: ['scan'], check: { palette: 3, screens: ['scan'], meters: Object.fromEntries([0, 1, 2, 3].map((k) => [String(k), ['green']])) } },
    'check.json screens in another order': { ids: [...IDS].reverse() },
    'a screens file the manifest does not list': { files: [...sl, { name: 'screens/extra.json', data: sl.find((f) => f.name === 'screens/scan.json').data }] },
    'a folder that is not the name folded': { sub: { folder: 'Other_Dir', name: 'SLEEK', author: '', basedOn: '', format: 2, palette: 3 } },
    'a 2.0 submission whose theme.json says format 1': { files: sl.map((f) => (f.name === 'theme.json' ? { name: f.name, data: Buffer.from(Buffer.from(f.data).toString().replace('"format": 2', '"format": 1')) } : f)) },
    'meters of the wrong length': { check: { palette: 3, screens: IDS, meters: { ...meters(), 2: ['green'] } } },
    'an unknown meter status': { check: { palette: 3, screens: IDS, meters: meters('purple') } },
    'a palette that is not 0 to 10': { sub: { folder: 'sleek', name: 'SLEEK', author: '', basedOn: '', format: 2, palette: 11 }, check: { palette: 11, screens: IDS, meters: { ...meters(), 11: IDS.map(() => 'green') } } },
    'no meters for the chosen palette': { sub: { folder: 'sleek', name: 'SLEEK', author: '', basedOn: '', format: 2, palette: 10 }, check: { palette: 10, screens: IDS, meters: meters() } },
    'a format that is neither 1 nor 2': { sub: { folder: 'sleek', name: 'SLEEK', author: '', basedOn: '', format: 3, palette: 0 } },
  };
  for (const [what, o] of Object.entries(cases)) {
    const root = tmp('uvt-root-');
    if (o.check === null) { const d = artifact2(); fs.rmSync(path.join(d, 'previews/check.json')); assert.equal(stageSubmission(d, root, ctx).ok, false, what); }
    else { const r = stageSubmission(artifact2(o), root, ctx); assert.equal(r.ok, false, what); assert.equal(r.error, 'The checks produced something unexpected, so nothing was accepted. A maintainer will look at it.', what); }
    assert.deepEqual(fs.readdirSync(root), [], what);
  }
});

test('clash across formats: a 1.0 theme called sleek blocks a 2.0 SLEEK', () => {
  const root = tmp('uvt-root-');
  assert.equal(stageSubmission(artifact({ sub: { folder: 'sleek', name: 'SLEEK', author: '', basedOn: '' }, folderOnDisk: 'sleek', files: { 'theme.json': '{"format":1,"name":"SLEEK"}' } }), root, ctx).ok, true);
  const r = stageSubmission(artifact2(), root, { ...ctx, issue: 13 });
  assert.equal(r.ok, false); assert.match(r.error, /already has a theme/);
  const root2 = tmp('uvt-root-');
  assert.equal(stageSubmission(artifact2(), root2, ctx).ok, true);
  assert.match(stageSubmission(artifact({ sub: { folder: 'sleek', name: 'SLEEK', author: '', basedOn: '' }, folderOnDisk: 'sleek', files: { 'theme.json': '{"format":1,"name":"SLEEK"}' } }), root2, { ...ctx, issue: 14 }).error, /already has/);
});

test('a GRIMOIRE theme keeps its palette, and the pull request shows that palette\'s meters', () => {
  const root = tmp('grim-'), all = { ...meters(), 10: IDS.map(() => 'amber') };
  const sub = { folder: 'sleek', name: 'SLEEK', author: '', basedOn: '', format: 2, palette: 10 };
  const r = stageSubmission(artifact2({ sub, check: { palette: 10, screens: IDS, meters: all } }), root, ctx);
  assert.equal(r.ok, true, r.error); assert.equal(r.palette, 10); assert.deepEqual(r.meters, all);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'themes/sleek/meta.json'), 'utf8')).palette, 10);
  const b = prBody(r, { issue: 12, login: 'someone', repo: 'o/r', sha: 'a'.repeat(40) });
  assert.match(b, /Palette: \*\*GRIMOIRE\*\*/);
  assert.match(b, /\| Screen \| UMBRAVOX \| BAPH0MAU5 \| COSMIC MUFFIN \| SLICK \| GRIMOIRE \|\n\| --- \| --- \| --- \| --- \| --- \| --- \|/);
  assert.match(b, /\| scan \| green \| green \| green \| green \| amber \|/);
});

test('the pull request text for a 2.0 theme: Scan large, the other screens in a table, palette name, meter table', () => {
  const root = tmp('uvt-root-');
  const r = stageSubmission(artifact2({ check: { palette: 3, screens: IDS, meters: { ...meters(), 1: IDS.map((_, i) => (i === 3 ? 'red' : 'amber')) } } }), root, ctx);
  const b = prBody(r, prCtx);
  const raw = 'https://raw.githubusercontent.com/Em3ritus/umbravox-community-themes/' + SHA + '/previews/sleek/';
  assert.ok(b.includes(raw + 'scan.png')); assert.ok(b.includes(raw + 'codex.png'));
  assert.ok(b.includes('SLICK')); assert.match(b, /Palette: \*\*SLICK\*\*/);
  assert.match(b, /UMBRAVOX/); assert.match(b, /BAPH0MAU5/); assert.match(b, /COSMIC MUFFIN/);
  assert.match(b, /\bred\b/); assert.match(b, /Closes #12/); assert.match(b, /Merge to approve/);
  assert.equal(/cyd\.png/.test(b), false);
});

test('names and ids in a 2.0 pull request text are escaped like v1', () => {
  const b = prBody({ ok: true, format: 2, folder: 'x', name: 'A`B @evil', files: ['theme.json'], palette: 0, screens: ['scan', 'a@b'], meters: { 0: ['green', 'green'], 1: ['x', 'y'], 2: ['green', 'green'], 3: ['green', 'green'] } }, prCtx);
  assert.equal(/@evil/.test(b), false); assert.equal(/a@b/.test(b), false);
  assert.equal(/\bx\b.*\by\b/.test(b.split('\n').filter((l) => l.startsWith('|')).join('')), false);
});

test('a 1.0 submission whose theme.json says format 2 is refused', () => {
  const root = tmp('uvt-root-');
  const r = stageSubmission(artifact({ files: { 'theme.json': '{"format":2,"name":"EMBER"}' } }), root, ctx);
  assert.equal(r.ok, false); assert.deepEqual(fs.readdirSync(root), []);
});

test('a 1.0 theme.json that starts with a byte order mark is staged as before', () => {
  const root = tmp('uvt-root-');
  const r = stageSubmission(artifact({ files: { 'theme.json': Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from('{"format":1,"name":"EMBER"}')]) } }), root, ctx);
  assert.equal(r.ok, true, r.error);
});
