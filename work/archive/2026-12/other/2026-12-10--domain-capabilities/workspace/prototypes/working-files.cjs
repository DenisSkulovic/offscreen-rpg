/* WSP-D01 revised direction specimen: pure contracts, NOT production SQL/auth. */
'use strict';
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const MAX = 512 * 1024;
const MAX_REV = 9223372036854775807n;
function need(test, code) {
  if (!test) throw new Error(code);
}
function validText(s) {
  return (
    typeof s === 'string' &&
    s.isWellFormed() &&
    !s.includes('\0') &&
    Buffer.byteLength(s) <= MAX
  );
}
function path(s) {
  need(
    typeof s === 'string' &&
      s.isWellFormed() &&
      s === s.normalize('NFC') &&
      s.length > 0 &&
      s.length <= 320 &&
      Buffer.byteLength(s) <= 1024 &&
      !/[\\:%\p{Cc}]/u.test(s) &&
      s.split('/').length <= 16 &&
      s.split('/').every((p) => p !== '' && p !== '.' && p !== '..'),
    'invalid-path',
  );
  return s;
}
function edit(body, oldText, newText) {
  need(
    validText(oldText) && oldText.length > 0 && validText(newText),
    'invalid-text',
  );
  const at = body.indexOf(oldText);
  need(at >= 0, 'not-matched');
  need(body.indexOf(oldText, at + 1) === -1, 'ambiguous');
  const out = body.slice(0, at) + newText + body.slice(at + oldText.length);
  need(validText(out), 'too-large');
  return out;
}
function boundary(s, at) {
  return (
    Number.isSafeInteger(at) &&
    at >= 0 &&
    at <= s.length &&
    !(
      at > 0 &&
      at < s.length &&
      /[\uD800-\uDBFF]/.test(s[at - 1]) &&
      /[\uDC00-\uDFFF]/.test(s[at])
    )
  );
}
function range(s, start, end, cap = 64 * 1024) {
  need(boundary(s, start) && boundary(s, end) && end >= start, 'invalid-range');
  const text = s.slice(start, end);
  need(Buffer.byteLength(text) <= cap, 'too-large');
  return { text, start, end, next: end < s.length ? end : null };
}
// Deliberately small flat file subset. Real transactions, roles, directories,
// deadlines and grant fences are NOT simulated as proof of their behavior.
class Desk {
  constructor(owner) {
    this.owner = owner;
    this.epoch = 1n;
    this.rev = 0n;
    this.files = new Map();
    this.receipts = new Map();
  }
  access(owner) {
    need(owner === this.owner, 'not-found');
  }
  current(owner, epoch) {
    this.access(owner);
    need(epoch === this.epoch, 'retired-epoch');
  }
  mutate(owner, epoch, key, op) {
    this.current(owner, epoch);
    // Fixed ordered tuple for this specimen only. Production canonical encoder
    // must specify every variant/version, not rely on arbitrary object ordering.
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          op.kind,
          op.path,
          op.stamp ?? null,
          op.text ?? null,
          op.oldText ?? null,
          op.newText ?? null,
          op.to ?? null,
        ]),
      )
      .digest('hex');
    const prior = this.receipts.get(key);
    if (prior) {
      need(prior.fingerprint === fingerprint, 'operation-conflict');
      return prior.stamp;
    }
    need(this.receipts.size < 3, 'receipt-cap'); // tiny proof bound only
    const name = path(op.path),
      item = this.files.get(name);
    need(op.stamp === null ? !item : item?.stamp === op.stamp, 'stale');
    need(this.rev < MAX_REV, 'revision-exhausted');
    const stamp = String(this.rev + 1n);
    let body;
    switch (op.kind) {
      case 'write':
        need(validText(op.text), 'invalid-text');
        body = op.text;
        break;
      case 'edit':
        need(item, 'not-found');
        body = edit(item.text, op.oldText, op.newText);
        break;
      case 'move':
        need(item, 'not-found');
        path(op.to);
        need(!this.files.has(op.to), 'exists');
        body = item.text;
        break;
      case 'remove':
        need(item, 'not-found');
        break;
      default:
        throw new Error('invalid-operation');
    }
    // In production these changes and receipt are one SQL transaction.
    if (op.kind === 'move' || op.kind === 'remove') this.files.delete(name);
    if (op.kind !== 'remove')
      this.files.set(
        op.kind === 'move' ? op.to : name,
        Object.freeze({ stamp, text: body }),
      );
    this.rev += 1n;
    this.receipts.set(key, { fingerprint, stamp });
    return stamp;
  }
  selected(owner, items) {
    this.access(owner);
    need(
      items.length > 0 &&
        new Set(items.map((x) => x.path)).size === items.length,
      'invalid-selection',
    );
    return items.map((x) => {
      const v = this.files.get(path(x.path));
      need(v?.stamp === x.stamp, 'stale');
      return Object.freeze({ path: x.path, stamp: v.stamp, text: v.text });
    });
  }
  // Boolean models a prerequisite supplied by a trusted owner; NOT authorization proof.
  retire(owner, epoch, ownerSettled) {
    this.current(owner, epoch);
    need(ownerSettled, 'unsettled');
    need(this.epoch < MAX_REV, 'epoch-exhausted');
    this.epoch += 1n;
    this.receipts.clear();
  }
}
const cases = [];
function check(label, f) {
  f();
  cases.push(label);
  console.log('PASS', label);
}
const fails = (fn, code) => assert.throws(fn, (e) => e.message === code);
check('Unicode NFC logical path', () =>
  assert.equal(path('人物/Éowyn.md'), '人物/Éowyn.md'),
);
for (const p of [
  '../x',
  'x/../y',
  '/x',
  'a//b',
  'a/./b',
  'C:x',
  'a\\b',
  'a/%2e%2e',
  'a\nb',
  'e\u0301.md',
])
  check('reject path ' + JSON.stringify(p), () =>
    fails(() => path(p), 'invalid-path'),
  );
check('exact edit preserves CRLF and non-BMP', () =>
  assert.equal(edit('a\r\n🪶\r\nz', '🪶', 'β'), 'a\r\nβ\r\nz'),
);
check('insert and delete via exact anchored edit', () =>
  assert.equal(edit(edit('abc', 'b', 'b!'), '!', ''), 'abc'),
);
check('ambiguous overlapping match', () =>
  fails(() => edit('aaa', 'aa', 'x'), 'ambiguous'),
);
check('absent match', () => fails(() => edit('abc', 'z', 'x'), 'not-matched'));
check('empty anchor refused', () =>
  fails(() => edit('abc', '', 'x'), 'invalid-text'),
);
check('result limit', () =>
  fails(() => edit('xy', 'x', 'a'.repeat(MAX)), 'too-large'),
);
check('byte limit and Unicode', () => {
  assert.equal(validText('é'.repeat(MAX / 2)), true);
  assert.equal(validText('é'.repeat(MAX / 2 + 1)), false);
  assert.equal(validText('\ud800'), false);
  assert.equal(validText('x\0'), false);
});
check('exact Unicode range', () =>
  assert.deepEqual(range('a🪶z', 1, 3), {
    text: '🪶',
    start: 1,
    end: 3,
    next: 3,
  }),
);
check('split surrogate refused', () =>
  fails(() => range('a🪶z', 1, 2), 'invalid-range'),
);
check('range cap', () => fails(() => range('éé', 0, 2, 3), 'too-large'));
const d = new Desk('A'),
  e = new Desk('B');
const w = (p, stamp, text) => ({ kind: 'write', path: p, stamp, text });
check('separate roots and scoped refusal', () => {
  d.mutate('A', 1n, 'e1', w('a.md', null, 'draft'));
  e.mutate('B', 1n, 'e1', w('a.md', null, 'different'));
  fails(() => d.selected('B', [{ path: 'a.md', stamp: '1' }]), 'not-found');
  assert.equal(
    e.selected('B', [{ path: 'a.md', stamp: '1' }])[0].text,
    'different',
  );
});
const selected = d.selected('A', [{ path: 'a.md', stamp: '1' }]);
check('matching effect replay is one mutation', () => {
  assert.equal(d.mutate('A', 1n, 'e1', w('a.md', null, 'draft')), '1');
  assert.equal(d.rev, 1n);
});
check('same key changed input refused', () =>
  fails(
    () => d.mutate('A', 1n, 'e1', w('a.md', null, 'changed')),
    'operation-conflict',
  ),
);
check('stale edit does not mutate', () => {
  fails(
    () =>
      d.mutate('A', 1n, 'stale', {
        kind: 'edit',
        path: 'a.md',
        stamp: '0',
        oldText: 'draft',
        newText: 'x',
      }),
    'stale',
  );
  assert.equal(d.rev, 1n);
});
check('selected bytes unaffected by later edit', () => {
  d.mutate('A', 1n, 'e2', {
    kind: 'edit',
    path: 'a.md',
    stamp: '1',
    oldText: 'draft',
    newText: 'chapter',
  });
  assert.equal(selected[0].text, 'draft');
  fails(() => d.selected('A', [{ path: 'a.md', stamp: '1' }]), 'stale');
});
check('no-overwrite move and original stamp invalidation', () => {
  d.mutate('A', 1n, 'e3', {
    kind: 'move',
    path: 'a.md',
    stamp: '2',
    to: 'renamed.md',
  });
  fails(() => d.selected('A', [{ path: 'a.md', stamp: '2' }]), 'stale');
  assert.equal(
    d.selected('A', [{ path: 'renamed.md', stamp: '3' }])[0].text,
    'chapter',
  );
});
check('receipt cap refuses new operation, not exact replay', () => {
  fails(() => d.mutate('A', 1n, 'e4', w('new.md', null, 'x')), 'receipt-cap');
  assert.equal(
    d.mutate('A', 1n, 'e3', {
      kind: 'move',
      path: 'a.md',
      stamp: '2',
      to: 'renamed.md',
    }),
    '3',
  );
});
check('unsettled retirement refused', () =>
  fails(() => d.retire('A', 1n, false), 'unsettled'),
);
check(
  'settled retirement keeps files and monotonic stamp; stale epoch refused',
  () => {
    d.retire('A', 1n, true);
    fails(
      () => d.mutate('A', 1n, 'e1', w('a.md', null, 'draft')),
      'retired-epoch',
    );
    assert.equal(
      d.selected('A', [{ path: 'renamed.md', stamp: '3' }])[0].text,
      'chapter',
    );
    assert.equal(d.mutate('A', 2n, 'e1', w('a.md', null, 'new')), '4');
  },
);
check('destination collision has no effect', () => {
  fails(
    () =>
      d.mutate('A', 2n, 'move', {
        kind: 'move',
        path: 'a.md',
        stamp: '4',
        to: 'renamed.md',
      }),
    'exists',
  );
  assert.equal(d.rev, 4n);
});
check('delete recreate does not reuse stamp', () => {
  d.mutate('A', 2n, 'e2', { kind: 'remove', path: 'a.md', stamp: '4' });
  assert.equal(d.mutate('A', 2n, 'e3', w('a.md', null, 'fresh')), '6');
  fails(() => d.selected('A', [{ path: 'a.md', stamp: '4' }]), 'stale');
});
check('selection cannot mix stale and valid stamps', () =>
  fails(
    () =>
      d.selected('A', [
        { path: 'renamed.md', stamp: '3' },
        { path: 'a.md', stamp: '4' },
      ]),
    'stale',
  ),
);
console.log(
  `${cases.length}/${cases.length} pure contract checks PASS; no SQL, role, filesystem, provider or integration proof.`,
);
