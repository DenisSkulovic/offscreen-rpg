// DOC-D01-01 T04: exact-text v2 logical codec proof. Invented data only; no network I/O.
// Expected bytes and digests are authored by hand (header string + Buffer + node:crypto SHA-256);
// they are never derived from the encoder under test.
import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import * as root from '../../dist/index.js';
import { TextVersioning } from '../../dist/index.js';
import { TextVersioningError } from '../../dist/model.js';
import { captureRef, captureText, decodeRevision, encodeRevision, validTextId } from '../../dist/revision.js';
import { DOC, DOC2, DOC_V5, MAX_TEXT, createMemoryOrigin, headerOf, keyOf, record, rejectsWith, sha } from '../fixtures/memory-origin.mjs';

const HEADER_1 = `["offscreen.text-revision.v2","${DOC}",1,null]\n`;

function service() {
  const origin = createMemoryOrigin();
  return { origin, svc: new TextVersioning(origin.store) };
}

/** Independent logical bytes of a stored genesis snapshot: skip the 13-byte ODV1 header, inflate. */
const logicalOf = (origin, ref) => inflateSync(origin.raw(keyOf(ref)).subarray(13));

function throwsCode(code, fn, label = '') {
  let threw = false;
  try {
    fn();
  } catch (e) {
    threw = true;
    assert.ok(e instanceof TextVersioningError, `${label}: expected TextVersioningError, got ${e}`);
    assert.equal(e.code, code, label);
  }
  assert.ok(threw, `${label}: expected ${code} but nothing was thrown`);
}

test('root export is exactly the service class and the error class', () => {
  assert.deepEqual(Object.keys(root).sort(), ['TextVersioning', 'TextVersioningError']);
  assert.equal(typeof TextVersioning.prototype.compare, 'undefined');
});

test('golden specimen: manual header, exact UTF-8 bytes, SHA, parent derivation', async () => {
  const { origin, svc } = service();
  const text = 'line one\r\nline two\n';
  const manual = Buffer.from(`["offscreen.text-revision.v2","${DOC}",1,null]\nline one\r\nline two\n`, 'utf8');
  const ref1 = await svc.create(DOC, text);
  assert.deepEqual(ref1, { format: 'text-v2', textId: DOC, generation: 1, revisionId: sha(manual) });
  assert.ok(logicalOf(origin, ref1).equals(manual));

  const manual2 = Buffer.from(`["offscreen.text-revision.v2","${DOC}",2,"${ref1.revisionId}"]\nline one\nline 2`, 'utf8');
  const ref2 = await svc.revise(ref1, 'line one\nline 2');
  assert.deepEqual(ref2, { format: 'text-v2', textId: DOC, generation: 2, revisionId: sha(manual2) });
  const read = await svc.read(ref2);
  assert.deepEqual(read, { ref: ref2, parent: ref1, text: 'line one\nline 2' });
  assert.deepEqual(await svc.read(ref1), { ref: ref1, parent: null, text });
});

const SPECIMENS = {
  empty: '',
  bom: '\uFEFFwith a leading BOM',
  'bom only': '\uFEFF',
  crlf: 'a\r\nb\r\n',
  lf: 'a\nb\n',
  'lone cr': 'a\rb',
  nul: 'a\u0000b\u0000',
  'trailing newline': 'text\n',
  'no trailing newline': 'text',
  'only newlines': '\n\n\n',
  'composed e-acute': 'caf\u00e9',
  'decomposed e-acute': 'cafe\u0301',
  astral: 'dragon \u{1f409} \u{20bb7}',
  'invalid JSON text': '{"a":1,}',
  'valid JSON text': '{"b": 2, "a": 1}',
  'json with escapes': '"\\u0041\\n"',
  'JSON array lexical': '[1,\n  2 ]',
  'header lookalike': `["offscreen.text-revision.v2","${DOC}",1,null]\nnested`,
  'line separators': 'a\u2028b\u2029c',
  'ascii control': '\u0001\u001f\u007f',
};

test('exact text specimens roundtrip byte for byte against the independent oracle', async () => {
  for (const [name, text] of Object.entries(SPECIMENS)) {
    const { origin, svc } = service();
    const want = Buffer.from(HEADER_1 + text, 'utf8');
    const ref = await svc.create(DOC, text);
    assert.equal(ref.revisionId, sha(want), name);
    assert.ok(logicalOf(origin, ref).equals(want), name);
    const got = await svc.read(ref);
    assert.ok(Object.is(got.text, text), `${name}: exact string`);
    assert.equal(got.parent, null, name);
  }
});

test('composed and decomposed Unicode are distinct revisions; BOM and no-BOM are distinct', async () => {
  const { svc } = service();
  const a = await svc.create(DOC, SPECIMENS['composed e-acute']);
  const b = await service().svc.create(DOC, SPECIMENS['decomposed e-acute']);
  const c = await service().svc.create(DOC, '\uFEFF');
  const d = await service().svc.create(DOC, '');
  assert.notEqual(a.revisionId, b.revisionId);
  assert.notEqual(c.revisionId, d.revisionId);
  // No normalization: revising composed -> decomposed is a real change, not a no-op.
  const rev = await svc.revise(a, SPECIMENS['decomposed e-acute']);
  assert.equal(rev.generation, 2);
  assert.equal((await svc.read(rev)).text, 'cafe\u0301');
  // BOM survives a revision chain verbatim.
  const bom = await svc.revise(rev, '\uFEFFx');
  assert.equal((await svc.read(bom)).text.charCodeAt(0), 0xfeff);
});

test('CRLF and LF are distinct and never normalized', async () => {
  const { svc } = service();
  const lf = await svc.create(DOC, 'a\nb');
  const crlf = await svc.revise(lf, 'a\r\nb');
  assert.equal(crlf.generation, 2);
  assert.equal((await svc.read(crlf)).text, 'a\r\nb');
  assert.equal((await svc.read(lf)).text, 'a\nb');
});

test('lexical JSON-looking text stays verbatim and is never parsed or rewritten', async () => {
  const { svc } = service();
  const ref = await svc.create(DOC, '{"z":1,   "a":[1,2,],}');
  assert.equal((await svc.read(ref)).text, '{"z":1,   "a":[1,2,],}');
  const next = await svc.revise(ref, '{"a":[1,2],"z":1}');
  assert.equal(next.generation, 2, 'semantically equal JSON is still different text');
});

test('v4 and v5-shaped text IDs are accepted with their own key and header; other shapes are refused', async () => {
  for (const id of [DOC, DOC2, DOC_V5]) {
    const { origin, svc } = service();
    const ref = await svc.create(id, 'x');
    assert.equal(ref.textId, id);
    assert.equal(ref.revisionId, sha(Buffer.from(`["offscreen.text-revision.v2","${id}",1,null]\nx`)));
    assert.deepEqual([...origin.map.keys()], [`text-versioning/v2/${id}/genesis.bin`]);
  }
  const bad = [
    '123E4567-E89B-42D3-A456-426614174000', // uppercase
    '123e4567-e89b-12d3-a456-426614174000', // version 1
    '123e4567-e89b-32d3-a456-426614174000', // version 3
    '123e4567-e89b-62d3-a456-426614174000', // version 6
    '123e4567-e89b-42d3-c456-426614174000', // variant c
    '123e4567-e89b-42d3-7456-426614174000', // variant 7
    '123e4567e89b42d3a456426614174000',
    ` ${DOC}`,
    `${DOC}\n`,
    `${DOC}/../x`,
    '',
    null,
    undefined,
    42,
    {},
    { toString: () => DOC },
  ];
  for (const id of bad) {
    const { origin, svc } = service();
    await rejectsWith(svc.create(id, 'x'), 'invalid-input');
    assert.equal(origin.trace.length, 0, `no I/O for ${String(id)}`);
    assert.throws(() => validTextId(id), (e) => e instanceof TextVersioningError && e.code === 'invalid-input');
  }
});

test('size bound: 524288 UTF-8 bytes accepted (ASCII and multibyte), +1 refused too-large with no I/O', async () => {
  const cases = {
    ascii: ['a'.repeat(MAX_TEXT), 'a'.repeat(MAX_TEXT + 1)],
    '3-byte': ['\u20ac'.repeat(174_762) + 'aa', '\u20ac'.repeat(174_762) + 'aaa'],
    '2-byte': ['\u00e9'.repeat(262_144), '\u00e9'.repeat(262_144) + 'a'],
    '4-byte': ['\u{1f409}'.repeat(131_072), '\u{1f409}'.repeat(131_072) + 'a'],
  };
  for (const [name, [fit, over]] of Object.entries(cases)) {
    assert.equal(Buffer.byteLength(fit, 'utf8'), MAX_TEXT, name);
    assert.equal(Buffer.byteLength(over, 'utf8'), MAX_TEXT + 1, name);
    const { origin, svc } = service();
    const ref = await svc.create(DOC, fit);
    assert.ok(logicalOf(origin, ref).equals(Buffer.from(HEADER_1 + fit, 'utf8')), name);
    assert.ok(Object.is((await svc.read(ref)).text, fit), name);
    origin.resetTrace();
    await rejectsWith(svc.create(DOC2, over), 'too-large');
    await rejectsWith(svc.revise(ref, over), 'too-large');
    assert.equal(origin.trace.length, 0, `${name}: refused before any I/O`);
  }
});

test('string length alone over the bound is too-large before any scan; over-long multibyte is too-large', async () => {
  const { origin, svc } = service();
  await rejectsWith(svc.create(DOC, 'a'.repeat(MAX_TEXT + 1)), 'too-large');
  await rejectsWith(svc.create(DOC, '\u20ac'.repeat(MAX_TEXT)), 'too-large');
  // A lone surrogate in an over-length string is still a size refusal first (bounded before isWellFormed).
  await rejectsWith(svc.create(DOC, '\ud800'.repeat(MAX_TEXT + 1)), 'too-large');
  assert.equal(origin.trace.length, 0);
  throwsCode('too-large', () => captureText('a'.repeat(MAX_TEXT + 1)));
  assert.equal(captureText('a'.repeat(MAX_TEXT)).length, MAX_TEXT);
});

test('lone surrogates are invalid-input, never replaced; well-formed pairs are accepted', async () => {
  for (const bad of ['\ud800', '\udc00', 'a\ud83d', '\udc09b', 'x\ude00\ud83d\udc09', '\ud83d']) {
    const { origin, svc } = service();
    await rejectsWith(svc.create(DOC, bad), 'invalid-input');
    assert.equal(origin.trace.length, 0);
    throwsCode('invalid-input', () => captureText(bad));
  }
  const { origin, svc } = service();
  const ref = await svc.create(DOC, 'a\ud83d\udc09b');
  assert.ok(logicalOf(origin, ref).equals(Buffer.concat([Buffer.from(HEADER_1, 'ascii'), Buffer.from([0x61, 0xf0, 0x9f, 0x90, 0x89, 0x62])])));
  // Revise also refuses a lone surrogate.
  await rejectsWith(svc.revise(ref, 'ok\udfff'), 'invalid-input');
});

test('non-string text is invalid-input and caller toString/valueOf are never invoked', async () => {
  const { origin, svc } = service();
  let calls = 0;
  const hostile = {
    toString() {
      calls += 1;
      return 'x';
    },
    valueOf() {
      calls += 1;
      return 'x';
    },
    [Symbol.toPrimitive]() {
      calls += 1;
      return 'x';
    },
  };
  for (const v of [hostile, new String('x'), 1, null, undefined, ['x'], Buffer.from('x'), Symbol('x')]) {
    await rejectsWith(svc.create(DOC, v), 'invalid-input');
  }
  const ref = await svc.create(DOC, 'ok');
  for (const v of [hostile, new String('x'), null, undefined, 7]) await rejectsWith(svc.revise(ref, v), 'invalid-input');
  assert.equal(calls, 0);
  assert.equal(origin.count('put'), 1, 'only the valid create wrote');
});

test('encoder: header stays within the 256-byte bound at the largest generation and decodes back', () => {
  const parent = { format: 'text-v2', textId: DOC, generation: Number.MAX_SAFE_INTEGER - 1, revisionId: 'f'.repeat(64) };
  const rec = encodeRevision(DOC, Number.MAX_SAFE_INTEGER, parent, 'z');
  const header = headerOf(DOC, Number.MAX_SAFE_INTEGER, 'f'.repeat(64));
  assert.ok(header.length - 1 <= 256);
  assert.ok(rec.bytes.equals(Buffer.from(`${header}z`, 'utf8')));
  assert.equal(rec.ref.revisionId, sha(rec.bytes));
  const back = decodeRevision(rec.bytes, rec.ref);
  assert.equal(back.ref.generation, Number.MAX_SAFE_INTEGER);
  assert.deepEqual(back.parent, parent);
  assert.equal(back.text, 'z');
});

test('encoder refuses an inconsistent parent/generation pairing', () => {
  const parent = record(DOC, 1, null, 'p').ref;
  throwsCode('invalid-input', () => encodeRevision(DOC, 1, parent, 'x'), 'gen 1 with parent');
  throwsCode('invalid-input', () => encodeRevision(DOC, 2, null, 'x'), 'gen 2 without parent');
  throwsCode('invalid-input', () => encodeRevision(DOC, 3, parent, 'x'), 'generation gap');
  throwsCode('invalid-input', () => encodeRevision(DOC2, 2, parent, 'x'), 'other text id');
  throwsCode('invalid-input', () => encodeRevision(DOC, 0, null, 'x'));
  throwsCode('invalid-input', () => encodeRevision(DOC, 1.5, null, 'x'));
  const ok = encodeRevision(DOC, 2, parent, 'x');
  assert.ok(ok.bytes.equals(Buffer.from(`["offscreen.text-revision.v2","${DOC}",2,"${parent.revisionId}"]\nx`)));
});

// ---- decode refusals (persisted data is corrupt, never invalid-input) ----

const good = record(DOC, 1, null, 'body\n');
const goodChild = record(DOC, 2, good.ref, 'child');
const withBody = (header, body) => Buffer.concat([Buffer.from(header, 'latin1'), Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8')]);
const corruptDecode = (bytes, expected, label) => throwsCode('corrupt', () => decodeRevision(bytes, expected), label);

test('decode accepts the exact canonical record, derives parent and returns private copies', () => {
  const out = decodeRevision(good.bytes, good.ref);
  assert.deepEqual(out.ref, good.ref);
  assert.equal(out.parent, null);
  assert.equal(out.text, 'body\n');
  assert.ok(out.bytes.equals(good.bytes) && out.bytes !== good.bytes);
  const child = decodeRevision(goodChild.bytes, goodChild.ref);
  assert.deepEqual(child.parent, good.ref);
  assert.deepEqual(decodeRevision(goodChild.bytes).ref, goodChild.ref, 'expected ref is optional');
  const copy = Buffer.from(good.bytes);
  const again = decodeRevision(copy);
  copy.fill(0);
  assert.equal(again.text, 'body\n', 'result does not alias the input');
  assert.equal(decodeRevision(record(DOC, 1, null, '\uFEFFbom').bytes).text, '\uFEFFbom');
});

test('decode refuses non-canonical headers', () => {
  const id = DOC;
  const cases = {
    'space after comma': `["offscreen.text-revision.v2", "${id}",1,null]\nb`,
    'space after bracket': `[ "offscreen.text-revision.v2","${id}",1,null]\nb`,
    'trailing space': `["offscreen.text-revision.v2","${id}",1,null] \nb`,
    'leading space': ` ["offscreen.text-revision.v2","${id}",1,null]\nb`,
    'CR before LF': `["offscreen.text-revision.v2","${id}",1,null]\r\nb`,
    'escaped text id': `["offscreen.text-revision.v2","\\u0031${id.slice(1)}",1,null]\nb`,
    'escaped format': `["offscreen.text-revision.\\u0076\\u0032","${id}",1,null]\nb`,
    'float generation': `["offscreen.text-revision.v2","${id}",1.0,null]\nb`,
    'exponent generation': `["offscreen.text-revision.v2","${id}",1e0,null]\nb`,
    'plus generation': `["offscreen.text-revision.v2","${id}",+1,null]\nb`,
    'leading zero generation': `["offscreen.text-revision.v2","${id}",01,null]\nb`,
    'tab separator': `["offscreen.text-revision.v2",\t"${id}",1,null]\nb`,
    'uppercase text id': `["offscreen.text-revision.v2","${id.toUpperCase()}",1,null]\nb`,
    'object instead of array': `{"a":"offscreen.text-revision.v2"}\nb`,
    'empty header': `\nb`,
    'not json': `not json\nb`,
    'truncated json': `["offscreen.text-revision.v2","${id}",1\nb`,
  };
  for (const [name, text] of Object.entries(cases)) corruptDecode(Buffer.from(text, 'latin1'), undefined, name);
  corruptDecode(withBody(`["offscreen.text-revision.v2","${id}",1,null]\n`, 'b').subarray(1), undefined, 'cut first byte');
  // Same header canonical passes (control).
  decodeRevision(Buffer.from(`["offscreen.text-revision.v2","${id}",1,null]\nb`));
});

test('decode refuses non-ASCII and control bytes in the header', () => {
  const base = `["offscreen.text-revision.v2","${DOC}",1,null]`;
  corruptDecode(Buffer.concat([Buffer.from(base.slice(0, 5)), Buffer.from([0xc3, 0xa9]), Buffer.from(`${base.slice(5)}\nb`)]), undefined, 'utf8 in header');
  corruptDecode(Buffer.concat([Buffer.from(base.slice(0, 5)), Buffer.from([0x00]), Buffer.from(`${base.slice(5)}\nb`)]), undefined, 'NUL in header');
  corruptDecode(Buffer.concat([Buffer.from(base.slice(0, 5)), Buffer.from([0x7f]), Buffer.from(`${base.slice(5)}\nb`)]), undefined, 'DEL in header');
});

test('decode refuses a missing LF, an LF at byte zero and an over-long header without an LF in bound', () => {
  const header = `["offscreen.text-revision.v2","${DOC}",1,null]`;
  corruptDecode(Buffer.from(header), undefined, 'no LF at all');
  corruptDecode(Buffer.alloc(0), undefined, 'empty');
  corruptDecode(Buffer.from('\nbody'), undefined, 'LF at zero');
  corruptDecode(Buffer.from(`${'x'.repeat(300)}\nbody`), undefined, 'header 300 bytes');
  // 256-byte noncanonical header with LF at the bound is searched (refused by canonical check) ...
  corruptDecode(Buffer.from(`${header}${' '.repeat(256 - header.length)}\nb`), undefined, 'padded to 256');
  // ... and one byte more is not even found within the bounded search.
  corruptDecode(Buffer.from(`${header}${' '.repeat(257 - header.length)}\nb`), undefined, 'padded to 257');
  // A LF that appears only after the bound is never used, even inside a 2 MiB-ish buffer.
  corruptDecode(Buffer.concat([Buffer.from(header), Buffer.alloc(400, 0x20), Buffer.from('\nb')]), undefined, 'far LF');
  // The first LF ends the header: a canonical header followed by body LFs is fine.
  assert.equal(decodeRevision(Buffer.from(`${header}\n\n\n`)).text, '\n\n');
});

test('decode refuses wrong tuple members', () => {
  const id = DOC;
  const pid = 'a'.repeat(64);
  const cases = {
    'wrong format': `["offscreen.document-revision.v1","${id}",1,null]\nb`,
    'format v3': `["offscreen.text-revision.v3","${id}",1,null]\nb`,
    'three members': `["offscreen.text-revision.v2","${id}",1]\nb`,
    'five members': `["offscreen.text-revision.v2","${id}",1,null,0]\nb`,
    'text id number': `["offscreen.text-revision.v2",5,1,null]\nb`,
    'text id v1 shape': `["offscreen.text-revision.v2","123e4567-e89b-12d3-a456-426614174000",1,null]\nb`,
    'text id bad variant': `["offscreen.text-revision.v2","123e4567-e89b-42d3-c456-426614174000",1,null]\nb`,
    'generation zero': `["offscreen.text-revision.v2","${id}",0,null]\nb`,
    'generation negative': `["offscreen.text-revision.v2","${id}",-1,"${pid}"]\nb`,
    'generation string': `["offscreen.text-revision.v2","${id}","1",null]\nb`,
    'generation unsafe': `["offscreen.text-revision.v2","${id}",9007199254740992,"${pid}"]\nb`,
    'generation huge': `["offscreen.text-revision.v2","${id}",1e400,"${pid}"]\nb`,
    'gen 1 with a parent': `["offscreen.text-revision.v2","${id}",1,"${pid}"]\nb`,
    'gen 2 with null parent': `["offscreen.text-revision.v2","${id}",2,null]\nb`,
    'gen 3 with null parent': `["offscreen.text-revision.v2","${id}",3,null]\nb`,
    'parent uppercase': `["offscreen.text-revision.v2","${id}",2,"${'A'.repeat(64)}"]\nb`,
    'parent short': `["offscreen.text-revision.v2","${id}",2,"${'a'.repeat(63)}"]\nb`,
    'parent long': `["offscreen.text-revision.v2","${id}",2,"${'a'.repeat(65)}"]\nb`,
    'parent non hex': `["offscreen.text-revision.v2","${id}",2,"${'g'.repeat(64)}"]\nb`,
    'parent object': `["offscreen.text-revision.v2","${id}",2,{"revisionId":"${pid}"}]\nb`,
    'parent number': `["offscreen.text-revision.v2","${id}",2,7]\nb`,
  };
  for (const [name, text] of Object.entries(cases)) corruptDecode(Buffer.from(text, 'latin1'), undefined, name);
  decodeRevision(Buffer.from(`["offscreen.text-revision.v2","${id}",2,"${pid}"]\nb`)); // control
});

test('decode refuses invalid UTF-8 bodies (fatal decoder) and accepts the BOM', () => {
  const header = headerOf(DOC, 1, null);
  const bodies = {
    'lone continuation': [0x80],
    'invalid start': [0xff],
    'truncated 2-byte': [0xc3],
    'truncated 3-byte': [0xe2, 0x82],
    'truncated 4-byte': [0xf0, 0x9f, 0x90],
    'overlong NUL': [0xc0, 0x80],
    'overlong slash': [0xe0, 0x80, 0xaf],
    'encoded surrogate': [0xed, 0xa0, 0x80],
    'above U+10FFFF': [0xf4, 0x90, 0x80, 0x80],
    'invalid in tail': [0x61, 0x62, 0xfe, 0x63],
  };
  for (const [name, body] of Object.entries(bodies)) corruptDecode(withBody(header, Buffer.from(body)), undefined, name);
  const bom = decodeRevision(withBody(header, Buffer.from([0xef, 0xbb, 0xbf, 0x61])));
  assert.equal(bom.text, '\uFEFFa');
  assert.equal(decodeRevision(withBody(header, Buffer.alloc(0))).text, '');
});

test('decode refuses wrong expected tuple, hash, generation or text ID', () => {
  corruptDecode(good.bytes, { ...good.ref, revisionId: 'b'.repeat(64) }, 'wrong hash');
  corruptDecode(good.bytes, { ...good.ref, generation: 2 }, 'wrong generation');
  corruptDecode(good.bytes, { ...good.ref, textId: DOC2 }, 'wrong text id');
  // Body flipped by one byte: header intact but record hash differs from the expected ref.
  const tampered = Buffer.from(good.bytes);
  tampered[tampered.length - 2] ^= 0x01;
  corruptDecode(tampered, good.ref, 'tampered body');
  decodeRevision(tampered); // still a structurally valid record when no ref is demanded
  // A valid record for another generation presented under the child ref.
  corruptDecode(good.bytes, goodChild.ref, 'other revision');
  corruptDecode(goodChild.bytes, good.ref, 'other revision reversed');
  // Parent hash differs: header itself is part of the hashed bytes.
  const sibling = record(DOC, 2, { ...good.ref, revisionId: 'c'.repeat(64) }, 'child');
  corruptDecode(sibling.bytes, goodChild.ref, 'different parent hash');
});

test('decode refuses bodies over 524288 bytes and total bytes over 1048576; accepts the body bound', () => {
  const header = headerOf(DOC, 1, null);
  const fit = withBody(header, Buffer.alloc(MAX_TEXT, 0x61));
  assert.equal(decodeRevision(fit).text.length, MAX_TEXT);
  corruptDecode(withBody(header, Buffer.alloc(MAX_TEXT + 1, 0x61)), undefined, 'body +1');
  corruptDecode(withBody(header, Buffer.alloc(1_048_576, 0x61)), undefined, 'total at cap with oversized body');
  corruptDecode(withBody(header, Buffer.alloc(1_048_577, 0x61)), undefined, 'over total cap');
  corruptDecode(withBody(header, Buffer.alloc(MAX_TEXT + 1, 0x61)), { ...good.ref }, 'oversized body with a ref');
});

test('decode refuses non-byte input', () => {
  for (const v of ['string', null, undefined, 5, {}, [1, 2, 3], new ArrayBuffer(8)]) {
    corruptDecode(v, undefined, String(v));
  }
});

// ---- ref and text capture: no user code reachable ----

async function refusedNoIo(svc, origin, ref, label) {
  origin.resetTrace();
  await rejectsWith(svc.read(ref), 'invalid-input');
  await rejectsWith(svc.revise(ref, 'next'), 'invalid-input');
  assert.equal(origin.trace.length, 0, `${label}: no I/O`);
  throwsCode('invalid-input', () => captureRef(ref), label);
}

test('getter, setter and non-enumerable ref fields are refused with zero getter invocations', async () => {
  const { origin, svc } = service();
  const ref = await svc.create(DOC, 'x');
  let calls = 0;
  for (const field of ['format', 'textId', 'generation', 'revisionId']) {
    const withGetter = { ...ref };
    Object.defineProperty(withGetter, field, {
      enumerable: true,
      configurable: true,
      get() {
        calls += 1;
        return ref[field];
      },
    });
    await refusedNoIo(svc, origin, withGetter, `getter ${field}`);
    const withSetter = { ...ref };
    Object.defineProperty(withSetter, field, { enumerable: true, configurable: true, set() { calls += 1; } });
    await refusedNoIo(svc, origin, withSetter, `setter ${field}`);
    const hidden = { ...ref };
    Object.defineProperty(hidden, field, { enumerable: false, configurable: true, value: ref[field] });
    await refusedNoIo(svc, origin, hidden, `non-enumerable ${field}`);
  }
  assert.equal(calls, 0, 'no accessor was executed');
});

test('proxy refs are refused before any trap runs, including revoked proxies', async () => {
  const { origin, svc } = service();
  const ref = await svc.create(DOC, 'x');
  const traps = [];
  const handler = new Proxy(
    {},
    {
      get(_t, name) {
        return (...args) => {
          traps.push(name);
          return Reflect[name](...args);
        };
      },
    },
  );
  await refusedNoIo(svc, origin, new Proxy({ ...ref }, handler), 'proxy of plain');
  await refusedNoIo(svc, origin, new Proxy(Object.freeze({ ...ref }), {}), 'transparent proxy');
  await refusedNoIo(svc, origin, new Proxy(new Proxy({ ...ref }, {}), {}), 'nested proxy');
  const revocable = Proxy.revocable({ ...ref }, {});
  revocable.revoke();
  await refusedNoIo(svc, origin, revocable.proxy, 'revoked proxy');
  assert.deepEqual(traps, []);
});

test('extra, missing, symbol and inherited ref fields are refused', async () => {
  const { origin, svc } = service();
  const ref = await svc.create(DOC, 'x');
  await refusedNoIo(svc, origin, { ...ref, extra: 1 }, 'extra field');
  await refusedNoIo(svc, origin, { ...ref, parent: null }, 'parent field');
  await refusedNoIo(svc, origin, { ...ref, [Symbol('s')]: 1 }, 'symbol field');
  await refusedNoIo(svc, origin, { format: ref.format, textId: ref.textId, generation: ref.generation }, 'missing revisionId');
  await refusedNoIo(svc, origin, { textId: ref.textId, generation: ref.generation, revisionId: ref.revisionId, extra: 1 }, 'missing format with extra');
  await refusedNoIo(svc, origin, { textId: ref.textId, generation: 1, revisionId: ref.revisionId, format: undefined }, 'undefined format');
  await refusedNoIo(svc, origin, Object.create(ref), 'inherited fields');
  await refusedNoIo(svc, origin, { ...ref, documentId: DOC }, 'legacy field');
  const legacy = { documentId: DOC, generation: 1, revisionId: ref.revisionId };
  await refusedNoIo(svc, origin, legacy, 'v1 shaped ref');
  await refusedNoIo(svc, origin, Object.assign(() => {}, ref), 'function carrying fields');
});

test('wrong ref value types and formats are refused', async () => {
  const { origin, svc } = service();
  const ref = await svc.create(DOC, 'x');
  const mutate = (patch) => ({ ...ref, ...patch });
  const variants = {
    'format v1': mutate({ format: 'text-v1' }),
    'format uppercase': mutate({ format: 'TEXT-V2' }),
    'text id bad': mutate({ textId: DOC.toUpperCase() }),
    'text id v1 nibble': mutate({ textId: '123e4567-e89b-12d3-a456-426614174000' }),
    'generation zero': mutate({ generation: 0 }),
    'generation negative': mutate({ generation: -1 }),
    'generation fraction': mutate({ generation: 1.5 }),
    'generation string': mutate({ generation: '1' }),
    'generation NaN': mutate({ generation: Number.NaN }),
    'generation unsafe': mutate({ generation: 2 ** 53 }),
    'generation infinity': mutate({ generation: Number.POSITIVE_INFINITY }),
    'revision upper': mutate({ revisionId: ref.revisionId.toUpperCase() }),
    'revision short': mutate({ revisionId: ref.revisionId.slice(1) }),
    'revision long': mutate({ revisionId: `${ref.revisionId}0` }),
    'revision non-hex': mutate({ revisionId: 'z'.repeat(64) }),
    'revision number': mutate({ revisionId: 5 }),
  };
  for (const [name, v] of Object.entries(variants)) await refusedNoIo(svc, origin, v, name);
});

test('native brands, arrays, exotic prototypes and primitives are refused as refs', async () => {
  const { origin, svc } = service();
  const ref = await svc.create(DOC, 'x');
  const fields = { ...ref };
  const decorate = (target) => Object.assign(target, fields);
  class Holder {
    constructor() {
      Object.assign(this, fields);
    }
  }
  const nsObject = await import('../../dist/index.js');
  const variants = {
    map: decorate(new Map()),
    set: decorate(new Set()),
    weakmap: decorate(new WeakMap()),
    date: decorate(new Date(0)),
    regexp: decorate(/x/),
    promise: decorate(Promise.resolve()),
    error: decorate(new Error('x')),
    array: decorate([]),
    buffer: decorate(Buffer.alloc(0)),
    uint8: decorate(new Uint8Array(0)),
    arraybuffer: decorate(new ArrayBuffer(0)),
    'boxed string': decorate(new String('x')),
    'boxed number': decorate(new Number(1)),
    'class instance': new Holder(),
    'module namespace': nsObject,
    null: null,
    undefined,
    string: 'text-v2',
    number: 1,
    boolean: true,
    symbol: Symbol('ref'),
    function: () => ref,
  };
  for (const [name, v] of Object.entries(variants)) await refusedNoIo(svc, origin, v, name);
  // A Symbol.toStringTag accessor on an otherwise valid ref is an extra own key: refused, never invoked.
  let invoked = 0;
  const tagged = { ...fields };
  Object.defineProperty(tagged, Symbol.toStringTag, { enumerable: false, get() { invoked += 1; return 'X'; } });
  await refusedNoIo(svc, origin, tagged, 'toStringTag accessor');
  assert.equal(invoked, 0);
});

test('plain, null-prototype and frozen refs are accepted and copied before the first await', async () => {
  const { svc } = service();
  const ref = await svc.create(DOC, 'one');
  const nullProto = Object.assign(Object.create(null), ref);
  assert.deepEqual((await svc.read(nullProto)).ref, ref);
  assert.deepEqual((await svc.read(Object.freeze({ ...ref }))).ref, ref);
  // Mutating the caller object right after the synchronous call does not change what is read.
  const mutable = { ...ref };
  const pending = svc.read(mutable);
  mutable.revisionId = 'f'.repeat(64);
  mutable.generation = 99;
  assert.deepEqual((await pending).ref, ref);
  // Returned refs are fresh copies of exactly four fields.
  const out = await svc.read(ref);
  assert.deepEqual(Object.keys(out.ref), ['format', 'textId', 'generation', 'revisionId']);
  out.ref.generation = 5;
  assert.equal((await svc.read(ref)).ref.generation, 1);
});

test('stored record whose bytes do not match the requested ref reads corrupt through the service', async () => {
  const { origin, svc } = service();
  const real = record(DOC, 1, null, 'real');
  const other = record(DOC, 1, null, 'other');
  const { encodeSnapshot } = await import('../../dist/encoding/physical.js');
  origin.put(keyOf(real.ref), await encodeSnapshot(other.bytes));
  await rejectsWith(svc.read(real.ref), 'corrupt');
  // Noncanonical header bytes at the right key are corrupt as well, never repaired.
  const spaced = Buffer.from(`["offscreen.text-revision.v2", "${DOC2}",1,null]\nx`, 'utf8');
  const claimed = { format: 'text-v2', textId: DOC2, generation: 1, revisionId: sha(spaced) };
  origin.put(keyOf(claimed), await encodeSnapshot(spaced));
  await rejectsWith(svc.read(claimed), 'corrupt');
});
