/* WSP-D01 design-only discriminators. No production SQL, auth, or filesystem. */
'use strict';
const assert = require('node:assert/strict');
const MAX_ENTRIES = 512;
const MAX_BODY = 512 * 1024;
const MAX_TOTAL = 8 * 1024 * 1024;
const need = (ok, code) => {
  if (!ok) throw new Error(code);
};
const bytes = (s) => Buffer.byteLength(s, 'utf8');
const parent = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const under = (p, root) => p === root || p.startsWith(root + '/');
function path(p) {
  need(
    typeof p === 'string' &&
      p.isWellFormed() &&
      p === p.normalize('NFC') &&
      p.length > 0 &&
      p.length <= 320 &&
      bytes(p) <= 1024 &&
      !/[\\:%\p{Cc}]/u.test(p) &&
      p.split('/').length <= 16 &&
      p.split('/').every((x) => x && x !== '.' && x !== '..'),
    'path',
  );
  return p;
}
function directory(entries, p) {
  need(p === '' || entries.get(p)?.kind === 'directory', 'parent');
}
function bounds(entries) {
  need(entries.size <= MAX_ENTRIES, 'entries');
  let total = 0;
  for (const [p, entry] of entries) {
    path(p);
    directory(entries, parent(p));
    if (entry.kind === 'file') {
      need(
        entry.text.isWellFormed() &&
          !entry.text.includes('\0') &&
          bytes(entry.text) <= MAX_BODY,
        'body',
      );
      total += bytes(entry.text);
    }
  }
  need(total <= MAX_TOTAL, 'bytes');
}
function checked(entries, p, stamp) {
  path(p);
  const e = entries.get(p);
  need(e?.stamp === stamp, 'stale');
  return e;
}
function page(text, startUtf16, maxUtf8Bytes) {
  need(
    Number.isSafeInteger(startUtf16) &&
      startUtf16 >= 0 &&
      startUtf16 <= text.length &&
      !(
        startUtf16 > 0 &&
        startUtf16 < text.length &&
        /[\uD800-\uDBFF]/.test(text[startUtf16 - 1]) &&
        /[\uDC00-\uDFFF]/.test(text[startUtf16])
      ),
    'range',
  );
  need(
    Number.isSafeInteger(maxUtf8Bytes) &&
      maxUtf8Bytes >= 4 &&
      maxUtf8Bytes <= 65536,
    'budget',
  );
  let endUtf16 = startUtf16,
    used = 0;
  for (const cp of text.slice(startUtf16)) {
    if (used + bytes(cp) > maxUtf8Bytes) break;
    used += bytes(cp);
    endUtf16 += cp.length;
  }
  return {
    startUtf16,
    endUtf16,
    text: text.slice(startUtf16, endUtf16),
    nextUtf16: endUtf16 < text.length ? endUtf16 : null,
  };
}
// Pure model: construct proposed result first, then commit a single Map swap.
// This models preflight invariants, not the native SQL implementation or its atomicity.
class Desk {
  revision = 0n;
  entries = new Map();
  commit(next) {
    bounds(next);
    this.entries = next;
    this.revision++;
  }
  put(p, expected, kind, text) {
    path(p);
    directory(this.entries, parent(p));
    const e = this.entries.get(p);
    need(
      expected === null
        ? !e
        : e?.stamp === expected && e.kind === 'file' && kind === 'file',
      'stale',
    );
    const next = new Map(this.entries);
    next.set(p, { kind, text, stamp: this.revision + 1n });
    this.commit(next);
  }
  move(from, expected, to, expectedRootRevision) {
    path(to);
    const source = checked(this.entries, from, expected);
    need(from !== to && !this.entries.has(to), 'collision');
    directory(this.entries, parent(to));
    if (source.kind === 'directory') {
      need(expectedRootRevision === this.revision, 'root-stale');
      need(!under(to, from), 'cycle');
    }
    const moved = [...this.entries].filter(([p]) => under(p, from));
    const next = new Map(this.entries);
    for (const [p] of moved) next.delete(p);
    for (const [p, entry] of moved) {
      const target = path(to + p.slice(from.length));
      need(!next.has(target), 'collision');
      next.set(target, { ...entry, stamp: this.revision + 1n });
    }
    this.commit(next);
  }
  remove(p, expected, recursive = false, expectedRootRevision) {
    const e = checked(this.entries, p, expected);
    if (recursive)
      need(
        e.kind === 'directory' && expectedRootRevision === this.revision,
        'root-stale',
      );
    else
      need(
        ![...this.entries.keys()].some((q) => q !== p && under(q, p)),
        'not-empty',
      );
    const next = new Map(this.entries);
    for (const q of next.keys()) if (under(q, p)) next.delete(q);
    this.commit(next);
  }
  select(items) {
    need(
      items.length > 0 &&
        items.length <= MAX_ENTRIES &&
        new Set(items.map((x) => x.path)).size === items.length,
      'selection',
    );
    const files = items.map(({ path: p, stamp }) => {
      const e = checked(this.entries, p, stamp);
      need(e.kind === 'file', 'file');
      return Object.freeze({ path: p, stamp, text: e.text });
    });
    need(files.reduce((n, f) => n + bytes(f.text), 0) <= MAX_TOTAL, 'bytes');
    return Object.freeze({
      revision: this.revision,
      files: Object.freeze(files),
    });
  }
}
const d = new Desk();
const mkdir = (p) => d.put(p, null, 'directory');
const write = (p, text) => d.put(p, null, 'file', text);
const stamp = (p) => d.entries.get(p).stamp;
function refused(f, code) {
  const before = [...d.entries],
    rev = d.revision;
  assert.throws(f, (e) => e.message === code);
  assert.deepEqual([...d.entries], before);
  assert.equal(d.revision, rev);
}
let n = 0;
function test(name, f) {
  f();
  n++;
  console.log('PASS', name);
}
test('parent must exist and be a directory', () => {
  refused(() => write('missing/a', 'x'), 'parent');
  write('plain', 'p');
  refused(() => write('plain/a', 'x'), 'parent');
});
test('tree setup and prefix sibling', () => {
  mkdir('a');
  mkdir('a/sub');
  write('a/sub/人物.md', 'a🪶z');
  mkdir('ab');
  write('ab/other', 'keep');
  mkdir('target');
});
test('stale descendant observation blocks move', () => {
  const root = d.revision,
    s = stamp('a');
  d.put('a/sub/人物.md', stamp('a/sub/人物.md'), 'file', 'edited');
  refused(() => d.move('a', s, 'target/new', root), 'root-stale');
});
test('move into own descendant refused', () =>
  refused(() => d.move('a', stamp('a'), 'a/sub/new', d.revision), 'cycle'));
test('existing destination refused', () =>
  refused(() => d.move('a', stamp('a'), 'ab', d.revision), 'collision'));
test('invalid descendant path is atomic refusal', () => {
  const long = 'x'.repeat(315);
  refused(() => d.move('a', stamp('a'), long, d.revision), 'path');
});
test('directory move rewrites descendants, not prefix siblings', () => {
  const old = stamp('a/sub/人物.md'),
    other = stamp('ab/other');
  d.move('a', stamp('a'), 'target/new', d.revision);
  assert.equal(d.entries.get('target/new/sub/人物.md').text, 'edited');
  assert.notEqual(stamp('target/new/sub/人物.md'), old);
  assert.equal(stamp('ab/other'), other);
  assert.equal(d.entries.has('a'), false);
  assert.equal(stamp('target/new/sub'), d.revision);
});
test('ordinary remove does not recursively delete', () =>
  refused(() => d.remove('target/new', stamp('target/new')), 'not-empty'));
test('recursive remove rejects stale observed root', () => {
  const root = d.revision;
  write('new-file', 'later');
  refused(
    () => d.remove('target/new', stamp('target/new'), true, root),
    'root-stale',
  );
});
test('selected bytes immutable under later mutation', () => {
  const p = 'target/new/sub/人物.md';
  const selected = d.select([{ path: p, stamp: stamp(p) }]);
  d.put(p, stamp(p), 'file', 'newer');
  assert.equal(selected.files[0].text, 'edited');
  refused(
    () => d.select([{ path: p, stamp: selected.files[0].stamp }]),
    'stale',
  );
});
test('duplicate and directory selections refuse', () => {
  const p = 'plain';
  refused(
    () =>
      d.select([
        { path: p, stamp: stamp(p) },
        { path: p, stamp: stamp(p) },
      ]),
    'selection',
  );
  refused(() => d.select([{ path: 'target', stamp: stamp('target') }]), 'file');
});
test('recursive deletion is exact subtree, not prefix', () => {
  d.remove('target/new', stamp('target/new'), true, d.revision);
  assert.equal(d.entries.has('target/new/sub/人物.md'), false);
  assert.equal(d.entries.has('target'), true);
  assert.equal(d.entries.has('ab/other'), true);
});
test('root not writable or removable', () => {
  refused(() => write('', 'bad'), 'path');
  refused(() => d.remove('', 0n, true, d.revision), 'path');
});
test('Unicode paging preserves UTF-16 offsets and CRLF', () => {
  const t = 'a🪶\r\nz';
  const p = page(t, 0, 4);
  assert.deepEqual(p, { startUtf16: 0, endUtf16: 1, text: 'a', nextUtf16: 1 });
  assert.deepEqual(page(t, 1, 4), {
    startUtf16: 1,
    endUtf16: 3,
    text: '🪶',
    nextUtf16: 3,
  });
  assert.equal(page(t, 3, 4).text, '\r\nz');
});
test('split surrogate and invalid page budget refuse', () => {
  assert.throws(() => page('a🪶', 2, 4), /range/);
  assert.throws(() => page('a', 0, 3), /budget/);
});
test('EOF and empty text', () => {
  assert.equal(page('', 0, 4).nextUtf16, null);
  assert.equal(page('a', 1, 4).text, '');
});
test('selection covers more than eight eligible files', () => {
  for (let i = 0; i < 12; i++) write(`chapter-${i}`, `part ${i}`);
  const selected = d.select(
    Array.from({ length: 12 }, (_, i) => ({
      path: `chapter-${i}`,
      stamp: stamp(`chapter-${i}`),
    })),
  );
  assert.equal(selected.files.length, 12);
});
test('aggregate body ceiling and no partial change', () => {
  const t = 'x'.repeat(MAX_BODY);
  for (let i = 0; i < 15; i++) write(`large-${i}`, t);
  refused(() => write('large-15', t), 'bytes');
});
console.log(
  `${n}/${n} pure contract checks PASS; no native database, auth, recovery or integration proof.`,
);
