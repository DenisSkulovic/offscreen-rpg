// DV-E1-01 T04: focused logical codec proof. Invented data only; no storage or network I/O.
// Expected bytes and digests are authored by hand here or computed with node:crypto over those
// hand-authored bytes; they are never derived from the implementation under test.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { types } from 'node:util';
import * as root from '../../dist/index.js';
import { canonicalBytes } from '../../dist/logical/canonical.js';
import { decodeRecord, encodeRecord, sameContent } from '../../dist/logical/logical-record.js';
import { DocumentVersioningError } from '../../dist/model.js';
import { captureContent, captureCreate, captureRecord, captureRevise } from '../../dist/validation.js';

const DOC = '123e4567-e89b-42d3-a456-426614174000';
const DOC2 = '123e4567-e89b-42d3-a456-426614174001';
const FORMAT = 'offscreen.document-revision.v1';
const SCHEMA = 'example.lore.v1';
const sha = (text) => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

function refuses(code, fn, label = '') {
  let threw = false;
  try {
    fn();
  } catch (e) {
    threw = true;
    assert.ok(e instanceof DocumentVersioningError, `${label}: expected DocumentVersioningError, got ${e}`);
    assert.equal(e.code, code, label);
  }
  assert.ok(threw, `${label}: expected ${code} but nothing was thrown`);
}

const jsonContent = (data) => ({ kind: 'json', schemaId: SCHEMA, data });
const genesis = (content) => ({ format: FORMAT, documentId: DOC, generation: 1, parent: null, content });

// Hand-authored envelope: key order content,documentId,format,generation,parent.
const manualGenesis = (contentJson) =>
  `{"content":${contentJson},"documentId":"${DOC}","format":"${FORMAT}","generation":1,"parent":null}`;
const manualJsonContent = (dataJson) => `{"data":${dataJson},"kind":"json","schemaId":"${SCHEMA}"}`;

// ---------------------------------------------------------------- export surface
test('root export is the error class and the 03 service class (types are erased)', () => {
  assert.deepEqual(Object.keys(root).sort(), ['DocumentVersioning', 'DocumentVersioningError']);
  assert.equal(root.DocumentVersioningError, DocumentVersioningError);
  const e = new DocumentVersioningError('corrupt');
  assert.ok(e instanceof Error);
  assert.equal(e.code, 'corrupt');
  assert.equal(e.name, 'DocumentVersioningError');
});

// ---------------------------------------------------------------- specimens with manual bytes
test('Markdown specimen: CRLF and final newline exact; manual bytes and SHA; lineage', () => {
  const m1 = manualGenesis(String.raw`{"body":"Harbor\r\nGate shut\n","kind":"markdown"}`);
  const b1 = Buffer.from(m1, 'utf8');
  // The canonical bytes carry backslash escapes, never raw CR/LF.
  assert.ok(!b1.includes(0x0d) && !b1.includes(0x0a));
  const h1 = createHash('sha256').update(b1).digest('hex');
  const r1 = encodeRecord(genesis({ kind: 'markdown', body: 'Harbor\r\nGate shut\n' }));
  assert.equal(Buffer.compare(r1.bytes, b1), 0);
  assert.deepEqual(r1.ref, { documentId: DOC, revisionId: h1, generation: 1 });
  // body round trips with literal CRLF and final LF
  const back = decodeRecord(b1, r1.ref);
  assert.equal(back.record.content.body, 'Harbor\r\nGate shut\n');
  assert.deepEqual(back.ref, r1.ref);

  const m2 = `{"content":{"body":"Gate open","kind":"markdown"},"documentId":"${DOC}","format":"${FORMAT}","generation":2,"parent":{"documentId":"${DOC}","generation":1,"revisionId":"${h1}"}}`;
  const input2 = {
    content: { body: 'Gate open', kind: 'markdown' },
    parent: { revisionId: h1, generation: 1, documentId: DOC },
    generation: 2,
    format: FORMAT,
    documentId: DOC,
  };
  const r2 = encodeRecord(input2);
  assert.equal(Buffer.compare(r2.bytes, Buffer.from(m2, 'utf8')), 0);
  assert.equal(r2.ref.revisionId, sha(m2));
  assert.equal(r2.ref.generation, 2);
  // Same content, different parent, different hash.
  const m3 = m2.replace('"generation":2', '"generation":2'); // same text
  assert.equal(sha(m3), r2.ref.revisionId);
  // A different document gives a different hash for the same content.
  const other = manualGenesis(String.raw`{"body":"Harbor\r\nGate shut\n","kind":"markdown"}`).replace(DOC, DOC2).replace(DOC, DOC2);
  assert.notEqual(sha(other), h1);
});

test('JSON specimen: reordered input same bytes, key 10 before 2, SHA from manual bytes', () => {
  const manual = manualGenesis(manualJsonContent('{"10":"ten","2":"two","a":[true,null,1]}'));
  const expectedHash = sha(manual);
  const orders = [
    { 2: 'two', 10: 'ten', a: [true, null, 1] },
    { a: [true, null, 1], 10: 'ten', 2: 'two' },
    JSON.parse('{"a":[true,null,1],"2":"two","10":"ten"}'),
  ];
  for (const data of orders) {
    const r = encodeRecord(genesis(jsonContent(data)));
    assert.equal(r.bytes.toString('utf8'), manual);
    assert.equal(r.ref.revisionId, expectedHash);
  }
  // Array order changes the hash.
  const swapped = manualGenesis(manualJsonContent('{"10":"ten","2":"two","a":[null,true,1]}'));
  const rs = encodeRecord(genesis(jsonContent({ 10: 'ten', 2: 'two', a: [null, true, 1] })));
  assert.equal(rs.bytes.toString('utf8'), swapped);
  assert.notEqual(rs.ref.revisionId, expectedHash);
  assert.equal(rs.ref.revisionId, sha(swapped));
});

test('nested JSON types, escapes, numbers, -0 and Unicode distinctness (manual expectations)', () => {
  const enc = (data) => encodeRecord(genesis(jsonContent(data))).bytes.toString('utf8');
  const wrap = (d) => manualGenesis(manualJsonContent(d));
  assert.equal(enc(-0), wrap('0'));
  assert.equal(enc([-0, 0]), wrap('[0,0]'));
  assert.equal(encodeRecord(genesis(jsonContent(-0))).ref.revisionId, encodeRecord(genesis(jsonContent(0))).ref.revisionId);
  assert.equal(enc({ n: { z: [], y: {}, x: [[1.5, 1e-7, 100, 0.1 + 0.2]] }, f: false }), wrap('{"f":false,"n":{"x":[[1.5,1e-7,100,0.30000000000000004]],"y":{},"z":[]}}'));
  assert.equal(enc(null), wrap('null'));
  assert.equal(enc(true), wrap('true'));
  assert.equal(enc(''), wrap('""'));
  // String "1" differs from number 1.
  assert.equal(enc('1'), wrap('"1"'));
  assert.equal(enc(1), wrap('1'));
  assert.notEqual(sha(wrap('"1"')), sha(wrap('1')));
  assert.notEqual(encodeRecord(genesis(jsonContent('1'))).ref.revisionId, encodeRecord(genesis(jsonContent(1))).ref.revisionId);
  // Composed and decomposed Unicode stay distinct with literal UTF-8 bytes.
  const composed = encodeRecord(genesis(jsonContent('é')));
  const decomposed = encodeRecord(genesis(jsonContent('é')));
  assert.equal(composed.bytes.toString('utf8'), wrap('"é"'));
  assert.equal(decomposed.bytes.toString('utf8'), wrap('"é"'));
  assert.ok(composed.bytes.includes(Buffer.from([0xc3, 0xa9])));
  assert.ok(decomposed.bytes.includes(Buffer.from([0x65, 0xcc, 0x81])));
  assert.notEqual(composed.ref.revisionId, decomposed.ref.revisionId);
  // RFC 8785 string escapes: lowercase \u00XX for other controls, literal DEL, U+2028 and astral.
  assert.equal(
    enc('\u0001\b\t\n\f\r"\\/\u001f\u007f \u{1F600}'),
    wrap(String.raw`"\u0001\b\t\n\f\r\"\\/\u001f` + '\u007f \u{1F600}"'),
  );
  // Keys sort by UTF-16 code units: astral (D83D) before U+FFFF, uppercase before lowercase.
  assert.equal(enc({ '￿': 1, '\u{1F600}': 2, b: 3, B: 4 }), wrap('{"B":4,"b":3,"\u{1F600}":2,"￿":1}'));
});

test('sameContent compares kind, schema and canonical bytes', () => {
  assert.equal(sameContent(jsonContent({ b: 1, a: 2 }), jsonContent({ a: 2, b: 1 })), true);
  assert.equal(sameContent(jsonContent([1, 2]), jsonContent([2, 1])), false);
  assert.equal(sameContent(jsonContent('1'), jsonContent(1)), false);
  assert.equal(sameContent(jsonContent(1), { kind: 'json', schemaId: 'example.other.v1', data: 1 }), false);
  assert.equal(sameContent({ kind: 'markdown', body: 'x' }, jsonContent('x')), false);
});

// ---------------------------------------------------------------- locale independence
test('locale-independent bytes in fresh processes (LC_ALL=C and C.UTF-8)', (t) => {
  const manual = manualGenesis(
    manualJsonContent('{"10":1,"2":2,"Z":3,"a":4,"b":5,"ä":6}'),
  );
  const expectedHex = Buffer.from(manual, 'utf8').toString('hex');
  const available = spawnSync('locale', ['-a'], { encoding: 'utf8' });
  t.diagnostic(`locale -a: ${available.error ? 'unavailable (' + available.error.code + ')' : available.stdout.split('\n').filter(Boolean).join(',')}`);
  const script = `
    const m = await import(process.argv[1]);
    const data = { '\\u00e4': 6, b: 5, a: 4, Z: 3, 2: 2, 10: 1 };
    const r = m.encodeRecord({ format: ${JSON.stringify(FORMAT)}, documentId: ${JSON.stringify(DOC)}, generation: 1, parent: null,
      content: { kind: 'json', schemaId: ${JSON.stringify(SCHEMA)}, data } });
    process.stdout.write(r.bytes.toString('hex') + ' ' + r.ref.revisionId);
  `;
  const url = new URL('../../dist/logical/logical-record.js', import.meta.url).href;
  for (const loc of ['C', 'C.UTF-8']) {
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script, url], {
      encoding: 'utf8',
      env: { ...process.env, LC_ALL: loc, LANG: loc },
    });
    assert.equal(child.status, 0, `${loc}: ${child.stderr}`);
    const [hex, digest] = child.stdout.split(' ');
    t.diagnostic(`LC_ALL=${loc} child ran, bytes ${hex.length / 2}`);
    assert.equal(hex, expectedHex, loc);
    assert.equal(digest, sha(manual), loc);
  }
});

// ---------------------------------------------------------------- strict decode refusals
test('decodeRecord accepts exact canonical bytes and returns private copies', () => {
  const manual = manualGenesis(manualJsonContent('{"10":"ten","2":"two"}'));
  const input = Buffer.from(manual, 'utf8');
  const r = decodeRecord(input, { documentId: DOC, revisionId: sha(manual), generation: 1 });
  input.fill(0);
  assert.equal(r.bytes.toString('utf8'), manual);
  assert.deepEqual(JSON.parse(JSON.stringify(r.record.content.data)), JSON.parse('{"10":"ten","2":"two"}'));
  assert.equal(r.ref.revisionId, sha(manual));
});

test('decodeRecord refuses malformed, noncanonical and invalid stored records as corrupt', () => {
  const goodContent = String.raw`{"body":"hi","kind":"markdown"}`;
  const good = manualGenesis(goodContent);
  const bytesOf = (s) => Buffer.from(s, 'utf8');
  decodeRecord(bytesOf(good)); // control: valid
  const parentOk = `{"documentId":"${DOC}","generation":1,"revisionId":"${'ab'.repeat(32)}"}`;
  const child = (extra = {}) =>
    `{"content":${goodContent},"documentId":"${extra.doc ?? DOC}","format":"${FORMAT}","generation":${extra.gen ?? 2},"parent":${extra.parent ?? parentOk}}`;
  decodeRecord(bytesOf(child())); // control: valid child
  const cases = {
    'duplicate key': `{"content":${goodContent},"documentId":"${DOC}","documentId":"${DOC}","format":"${FORMAT}","generation":1,"parent":null}`,
    'duplicate nested key': manualGenesis(`{"body":"a","body":"b","kind":"markdown"}`),
    'order swapped': `{"documentId":"${DOC}","content":${goodContent},"format":"${FORMAT}","generation":1,"parent":null}`,
    'nested order swapped': manualGenesis(`{"kind":"markdown","body":"hi"}`),
    'space after colon': good.replace('"format":', '"format": '),
    'space after comma': good.replace(',"documentId"', ', "documentId"'),
    'trailing newline': good + '\n',
    'leading space': ' ' + good,
    'extra field': good.replace('"parent":null', '"parent":null,"zzz":1'),
    'extra nested field': manualGenesis(`{"body":"hi","kind":"markdown","x":1}`),
    'missing parent': `{"content":${goodContent},"documentId":"${DOC}","format":"${FORMAT}","generation":1}`,
    'missing content': `{"documentId":"${DOC}","format":"${FORMAT}","generation":1,"parent":null}`,
    'wrong format': good.replace('.v1"', '.v2"'),
    'uppercase uuid': good.replace(DOC, DOC.toUpperCase()),
    'uuid v1': good.replace('42d3', '12d3'),
    'uuid bad variant': good.replace('a456', 'c456'),
    'short uuid': good.replace(DOC, DOC.slice(1)),
    'parent revisionId uppercase': child({ parent: parentOk.replace('ab'.repeat(32), 'AB'.repeat(32)) }),
    'parent revisionId short': child({ parent: parentOk.replace('ab'.repeat(32), 'ab'.repeat(31)) }),
    'parent revisionId non-hex': child({ parent: parentOk.replace('ab'.repeat(32), 'zz'.repeat(32)) }),
    'parent other document': child({ parent: parentOk.replace(DOC, DOC2) }),
    'genesis generation 2': good.replace('"generation":1', '"generation":2'),
    'child generation 3 on parent 1': child({ gen: 3 }),
    'generation zero': good.replace('"generation":1', '"generation":0'),
    'generation fractional': good.replace('"generation":1', '"generation":1.5'),
    'generation noncanonical 1.0': good.replace('"generation":1', '"generation":1.0'),
    'generation unsafe parent': child({ parent: parentOk.replace('"generation":1', '"generation":9007199254740992'), gen: 9007199254740993 }),
    'generation max safe parent overflow': child({ parent: parentOk.replace('"generation":1', '"generation":9007199254740991'), gen: 9007199254740992 }),
    'schemaId uppercase': manualGenesis(`{"data":1,"kind":"json","schemaId":"Example.lore.v1"}`),
    'schemaId no version': manualGenesis(`{"data":1,"kind":"json","schemaId":"example.lore"}`),
    'schemaId v0': manualGenesis(`{"data":1,"kind":"json","schemaId":"example.lore.v0"}`),
    'schemaId empty': manualGenesis(`{"data":1,"kind":"json","schemaId":""}`),
    'unknown kind': manualGenesis(`{"body":"hi","kind":"text"}`),
    'lone surrogate escaped value': manualGenesis(manualJsonContent(String.raw`"\ud800"`)),
    'lone low surrogate escaped value': manualGenesis(manualJsonContent(String.raw`"\udc00"`)),
    'lone surrogate escaped key': manualGenesis(manualJsonContent(String.raw`{"\ud800":1}`)),
    'escaped ascii (noncanonical)': manualGenesis(manualJsonContent(String.raw`"\u0061"`)),
    'uppercase hex escape': manualGenesis(manualJsonContent(String.raw`"\u001F"`)),
    'escaped slash': manualGenesis(manualJsonContent(String.raw`"\/"`)),
    'exponent number': manualGenesis(manualJsonContent('1e0')),
    'negative zero literal': manualGenesis(manualJsonContent('-0')),
    'plus exponent form': manualGenesis(manualJsonContent('1E+21')),
    'unsafe integer value': manualGenesis(manualJsonContent('9007199254740993')),
    'trailing garbage': good + '{}',
    'not json': 'not json',
    'empty': '',
    'json array': '[]',
    'null': 'null',
  };
  for (const [label, text] of Object.entries(cases)) {
    refuses('corrupt', () => decodeRecord(bytesOf(text)), label);
  }
  // Byte-level refusals.
  refuses('corrupt', () => decodeRecord(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytesOf(good)])), 'BOM');
  refuses('corrupt', () => decodeRecord(Buffer.concat([bytesOf(manualGenesis('{"body":"')), Buffer.from([0xff]), bytesOf('","kind":"markdown"}' + good.slice(manualGenesis('{"body":"","kind":"markdown"}').length - 0))])), 'invalid utf8 0xff');
  const withBytes = (mid) => Buffer.concat([bytesOf('{"content":{"body":"'), Buffer.from(mid), bytesOf(`","kind":"markdown"},"documentId":"${DOC}","format":"${FORMAT}","generation":1,"parent":null}`)]);
  decodeRecord(withBytes([0xc3, 0xa9])); // control: valid UTF-8 e-acute is canonical
  refuses('corrupt', () => decodeRecord(withBytes([0xc3])), 'truncated sequence');
  refuses('corrupt', () => decodeRecord(withBytes([0xc0, 0xaf])), 'overlong');
  refuses('corrupt', () => decodeRecord(withBytes([0xed, 0xa0, 0x80])), 'encoded surrogate');
  refuses('corrupt', () => decodeRecord(withBytes([0xf4, 0x90, 0x80, 0x80])), 'above U+10FFFF');
  refuses('corrupt', () => decodeRecord(new Uint8Array(0)), 'empty bytes');
  refuses('corrupt', () => decodeRecord('string'), 'not bytes');
  // Expected-ref mismatches.
  const ref = { documentId: DOC, revisionId: sha(good), generation: 1 };
  decodeRecord(bytesOf(good), ref);
  refuses('corrupt', () => decodeRecord(bytesOf(good), { ...ref, revisionId: 'cd'.repeat(32) }), 'digest mismatch');
  refuses('corrupt', () => decodeRecord(bytesOf(good), { ...ref, generation: 2 }), 'generation mismatch');
  refuses('corrupt', () => decodeRecord(bytesOf(good), { ...ref, documentId: DOC2 }), 'document mismatch');
  refuses('invalid-input', () => decodeRecord(bytesOf(good), { ...ref, revisionId: 'nope' }), 'malformed expected ref is caller error');
});

// ---------------------------------------------------------------- caller-side capture refusals
const create = (data) => captureCreate({ documentId: DOC, content: jsonContent(data) });

test('capture refuses lone surrogates in keys and values', () => {
  for (const bad of ['\ud800', '\udc00', 'a\ud800b', '\udc00\ud800']) {
    refuses('invalid-input', () => create(bad), 'value');
    refuses('invalid-input', () => create({ [bad]: 1 }), 'key');
    refuses('invalid-input', () => captureContent({ kind: 'markdown', body: bad }), 'markdown');
  }
  create('😀'); // valid pair accepted
});

test('capture refuses non-finite, unsafe, unsupported primitives', () => {
  for (const bad of [NaN, Infinity, -Infinity]) refuses('invalid-input', () => create(bad), String(bad));
  for (const bad of [2 ** 53, -(2 ** 53), 1e21, 9007199254740993, Number.MAX_VALUE]) {
    refuses('invalid-input', () => create(bad), `unsafe ${bad}`);
  }
  create(Number.MAX_SAFE_INTEGER);
  create(Number.MIN_SAFE_INTEGER);
  create(Number.MAX_SAFE_INTEGER + 0.5 === 2 ** 53 ? 0.5 : 1.5);
  for (const bad of [undefined, () => 1, Symbol('x'), 10n, [undefined], { a: undefined }]) {
    refuses('invalid-input', () => create(bad), `unsupported ${String(bad)}`);
  }
  // `data` itself absent.
  refuses('invalid-input', () => captureContent({ kind: 'json', schemaId: SCHEMA, other: 1 }), 'missing data');
});

test('capture refuses array holes, extras, symbols, accessors and exotic prototypes', () => {
  // eslint-disable-next-line no-sparse-arrays
  refuses('invalid-input', () => create([1, , 2]), 'hole');
  refuses('invalid-input', () => create(new Array(3)), 'all holes');
  const extra = [1, 2];
  extra.extra = 3;
  refuses('invalid-input', () => create(extra), 'extra named prop');
  const symArr = [1];
  symArr[Symbol('s')] = 1;
  refuses('invalid-input', () => create(symArr), 'array symbol key');
  const symObj = { a: 1, [Symbol('s')]: 2 };
  refuses('invalid-input', () => create(symObj), 'object symbol key');
  let reads = 0;
  const accArr = [1, 2];
  Object.defineProperty(accArr, 1, { get() { reads += 1; return 2; }, enumerable: true, configurable: true });
  refuses('invalid-input', () => create(accArr), 'array accessor');
  const nullProtoArr = Object.setPrototypeOf([1], null);
  refuses('invalid-input', () => create(nullProtoArr), 'array null proto');
  class Sub extends Array {}
  refuses('invalid-input', () => create(Sub.from([1])), 'array subclass');
  refuses('invalid-input', () => create(Object.create({ inherited: 1 })), 'custom prototype');
  refuses('invalid-input', () => create(new (class Foo { constructor() { this.a = 1; } })()), 'class instance');
  refuses('invalid-input', () => create(Object.create(Array.prototype)), 'object with Array.prototype');
  refuses('invalid-input', () => create(Object.create(null, { hidden: { value: 1, enumerable: false } })), 'non-enumerable');
  refuses('invalid-input', () => create(new Uint8Array([1])), 'typed array');
  refuses('invalid-input', () => create(Object.freeze(new Foo2())), 'frozen exotic');
  refuses('invalid-input', () => create(Object(1)), 'boxed');
  refuses('invalid-input', () => create(function f() {}), 'function');
  assert.equal(reads, 0);
  create([[], {}, [[1]]]);
  create(Object.freeze({ a: Object.freeze([1]) })); // frozen plain data accepted
  function Foo2() { this.a = 1; }
});

test('capture refuses DTO wrappers with bad shape or getters', () => {
  const content = { kind: 'markdown', body: 'x' };
  refuses('invalid-input', () => captureCreate({ documentId: DOC, content, extra: 1 }), 'extra');
  refuses('invalid-input', () => captureCreate({ documentId: DOC }), 'missing');
  refuses('invalid-input', () => captureCreate(null), 'null');
  refuses('invalid-input', () => captureCreate([DOC, content]), 'array');
  refuses('invalid-input', () => captureCreate({ documentId: DOC.toUpperCase(), content }), 'uuid');
  refuses('invalid-input', () => captureCreate({ documentId: DOC, content: { kind: 'markdown', body: 'x', more: 1 } }), 'content extra');
  refuses('invalid-input', () => captureCreate({ documentId: DOC, content: { kind: 'json', schemaId: 'Bad', data: 1 } }), 'schema');
  refuses('invalid-input', () => captureCreate({ documentId: DOC, content: { kind: 'json', schemaId: 'x'.repeat(120) + '.v1', data: 1 } }), 'schema too long');
  refuses('invalid-input', () => captureContent({ kind: 'markdown', body: 1 }), 'body type');
  let calls = 0;
  const getterDto = { documentId: DOC };
  Object.defineProperty(getterDto, 'content', { get() { calls += 1; return content; }, enumerable: true });
  refuses('invalid-input', () => captureCreate(getterDto), 'getter content');
  const getterKind = {};
  Object.defineProperty(getterKind, 'kind', { get() { calls += 1; return 'markdown'; }, enumerable: true });
  Object.defineProperty(getterKind, 'body', { get() { calls += 1; return 'x'; }, enumerable: true });
  refuses('invalid-input', () => captureContent(getterKind), 'getter kind');
  assert.equal(calls, 0);
  const parent = { documentId: DOC, revisionId: 'ab'.repeat(32), generation: 1 };
  refuses('parent-mismatch', () => captureRevise({ documentId: DOC2, expectedParent: parent, content }), 'revise other doc');
  refuses('invalid-input', () => captureRevise({ documentId: DOC, expectedParent: { ...parent, revisionId: 'xx' }, content }), 'revise bad parent');
  refuses('invalid-input', () => captureRevise({ documentId: DOC, expectedParent: { ...parent, generation: Number.MAX_SAFE_INTEGER }, content }), 'revise overflow');
  const ok = captureRevise({ documentId: DOC, expectedParent: parent, content });
  assert.equal(ok.expectedParent.generation, 1);
  refuses('invalid-input', () => captureRecord({ ...genesis(content), generation: 1, format: 'x' }), 'record format');
  refuses('invalid-input', () => captureRecord({ ...genesis(content), generation: 2 }), 'genesis generation');
  refuses('parent-mismatch', () => captureRecord({ ...genesis(content), generation: 3, parent }), 'record generation skip');
});

test('getters are never invoked (data, array and nested)', () => {
  let count = 0;
  const getterObj = {};
  Object.defineProperty(getterObj, 'a', { get() { count += 1; return 1; }, enumerable: true });
  refuses('invalid-input', () => create(getterObj), 'getter');
  const setterOnly = {};
  Object.defineProperty(setterOnly, 'a', { set() { count += 1; }, enumerable: true });
  refuses('invalid-input', () => create(setterOnly), 'setter only');
  const nested = { ok: [1, { deep: {} }] };
  Object.defineProperty(nested.ok[1].deep, 'g', { get() { count += 1; return 1; }, enumerable: true });
  const before = count;
  refuses('invalid-input', () => create(nested), 'deep getter');
  assert.equal(count, before, 'capture did not invoke any getter');
  assert.equal(before, 0);
});

test('proxy refused with zero traps, including revoked and nested proxies', () => {
  let traps = 0;
  const handler = new Proxy({}, { get: (_t, name) => (...args) => { traps += 1; return Reflect[name](...args); } });
  // The handler itself is a proxy: any trap lookup is counted via the handler get trap, so
  // every operation on `proxied` would increment `traps` (even the trap-method lookup).
  const targets = [{ a: 1 }, [1, 2], () => 1, new Map(), {}];
  for (const target of targets) {
    const proxied = new Proxy(target, handler);
    refuses('invalid-input', () => create(proxied), 'direct');
    refuses('invalid-input', () => create({ k: proxied }), 'nested in object');
    refuses('invalid-input', () => create([proxied]), 'nested in array');
    refuses('invalid-input', () => captureCreate({ documentId: DOC, content: proxied }), 'as content');
    refuses('invalid-input', () => captureCreate(proxied), 'as DTO');
    refuses('invalid-input', () => captureRecord(proxied), 'as record');
  }
  const { proxy, revoke } = Proxy.revocable({ a: 1 }, handler);
  revoke();
  assert.equal(types.isProxy(proxy), true);
  refuses('invalid-input', () => create(proxy), 'revoked');
  refuses('invalid-input', () => create({ k: [proxy] }), 'revoked nested');
  refuses('invalid-input', () => captureCreate(proxy), 'revoked DTO');
  // Proxy-of-proxy and proxy with null prototype target.
  refuses('invalid-input', () => create(new Proxy(new Proxy({}, handler), handler)), 'double');
  refuses('invalid-input', () => create(new Proxy(Object.create(null), handler)), 'null-proto target');
  assert.equal(traps, 0);
});

test('cycles refused; repeated shared non-cyclic objects accepted', () => {
  const a = { name: 'a' };
  a.self = a;
  refuses('invalid-input', () => create(a), 'object self cycle');
  const arr = [1];
  arr.push(arr);
  refuses('invalid-input', () => create(arr), 'array self cycle');
  const x = { y: {} };
  x.y.back = x;
  refuses('invalid-input', () => create(x), 'indirect cycle');
  const mixed = { list: [] };
  mixed.list.push({ owner: mixed });
  refuses('invalid-input', () => create(mixed), 'mixed cycle');
  // Shared (diamond) reference is not a cycle and serializes twice.
  const shared = { v: 1 };
  const sharedArr = [0];
  const r = encodeRecord(genesis(jsonContent({ a: shared, b: shared, c: [shared, shared], d: sharedArr, e: [sharedArr, sharedArr] })));
  assert.equal(
    r.bytes.toString('utf8'),
    manualGenesis(manualJsonContent('{"a":{"v":1},"b":{"v":1},"c":[{"v":1},{"v":1}],"d":[0],"e":[[0],[0]]}')),
  );
  // Cycle detection is path-based: a sibling revisit after the first subtree finished stays valid.
  const leaf = [];
  const diamond = { l: { leaf }, r: { leaf } };
  create(diamond);
});

test('null-prototype and ordinary objects with own __proto__/constructor are data keys', () => {
  const manual = manualGenesis(manualJsonContent('{"__proto__":1,"a":3,"constructor":2}'));
  const ordinary = JSON.parse('{"constructor":2,"a":3,"__proto__":1}');
  assert.equal(Object.getPrototypeOf(ordinary), Object.prototype);
  assert.ok(Object.hasOwn(ordinary, '__proto__'));
  const nul = Object.create(null);
  Object.defineProperty(nul, 'constructor', { value: 2, enumerable: true, writable: true, configurable: true });
  Object.defineProperty(nul, 'a', { value: 3, enumerable: true, writable: true, configurable: true });
  Object.defineProperty(nul, '__proto__', { value: 1, enumerable: true, writable: true, configurable: true });
  assert.equal(Object.getPrototypeOf(nul), null);
  const ordinaryDefine = {};
  for (const [k, v] of [['__proto__', 1], ['a', 3], ['constructor', 2]]) {
    Object.defineProperty(ordinaryDefine, k, { value: v, enumerable: true, writable: true, configurable: true });
  }
  assert.equal(Object.getPrototypeOf(ordinaryDefine), Object.prototype);
  const expectedHash = sha(manual);
  for (const data of [ordinary, nul, ordinaryDefine]) {
    const r = encodeRecord(genesis(jsonContent(data)));
    assert.equal(r.bytes.toString('utf8'), manual);
    assert.equal(r.ref.revisionId, expectedHash);
    const captured = create(data).content.data;
    assert.equal(Object.getPrototypeOf(captured), null, 'captured data is null-prototype');
    assert.ok(Object.hasOwn(captured, '__proto__'));
    assert.equal(captured.__proto__, 1);
    assert.equal(captured.constructor, 2);
  }
  // Decoding the same bytes round-trips as data keys with no prototype pollution.
  const back = decodeRecord(Buffer.from(manual, 'utf8'));
  assert.equal(back.ref.revisionId, expectedHash);
  assert.equal(Object.getPrototypeOf(back.record.content.data), null);
  assert.equal(Object.hasOwn(back.record.content.data, '__proto__'), true);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.a, undefined);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
  assert.deepEqual(Object.getOwnPropertyNames(Object.prototype).includes('a'), false);
});

// ---------------------------------------------------------------- boundaries
const nestArrays = (levels) => {
  let v = [];
  for (let i = 1; i < levels; i += 1) v = [v];
  return v;
};
const nestObjects = (levels) => {
  let v = {};
  for (let i = 1; i < levels; i += 1) v = { k: v };
  return v;
};

test('JSON depth: deepest container at depth 63 and 64 accepted, 65 refused too-large', () => {
  // `levels` nested containers put the deepest one at depth levels-1 (data root is depth 0).
  for (const nest of [nestArrays, nestObjects]) {
    create(nest(64)); // deepest depth 63
    const ok = create(nest(65)); // deepest depth 64
    assert.ok(ok);
    refuses('too-large', () => create(nest(66)), 'depth 65');
    refuses('too-large', () => create(nest(200)), 'depth 199');
  }
  // Manual depth-64 bytes round-trip through the strict decoder.
  const manual = manualGenesis(manualJsonContent('['.repeat(65) + ']'.repeat(65)));
  const r = encodeRecord(genesis(jsonContent(nestArrays(65))));
  assert.equal(r.bytes.toString('utf8'), manual);
  decodeRecord(Buffer.from(manual, 'utf8'));
  const tooDeep = manualGenesis(manualJsonContent('['.repeat(66) + ']'.repeat(66)));
  refuses('corrupt', () => decodeRecord(Buffer.from(tooDeep, 'utf8')), 'stored depth 65');
  // Scalars below a depth-64 container remain legal; depth is about containers.
  let leafy = [1];
  for (let i = 1; i < 65; i += 1) leafy = [leafy];
  create(leafy);
  // Absurdly deep input is refused before the stack can overflow.
  refuses('too-large', () => create(nestArrays(100000)), 'very deep');
});

test('JSON nodes plus keys: 99,999 / 100,000 accepted, 100,001 too-large', () => {
  // Array: data node counts 1, each element 1.
  const arrOf = (n) => new Array(n).fill(0);
  create(arrOf(99_998)); // 99,999
  const exact = create(arrOf(99_999)); // 100,000
  assert.equal(exact.content.data.length, 99_999);
  refuses('too-large', () => create(arrOf(100_000)), '100,001');
  // Object keys count too: 1 + 2k nodes. k=49,999 -> 99,999; k=50,000 -> 100,001.
  const objOf = (k) => Object.fromEntries(Array.from({ length: k }, (_, i) => ['k' + i, 0]));
  create(objOf(49_999));
  refuses('too-large', () => create(objOf(50_000)), 'objects 100,001');
  // Mixed: 1 (data) + 2*49,998 (keys+values) = 99,997; z key + [] value = 99,999; [0] = 100,000; [0,0] = 100,001.
  const mixedWith = (z) => Object.assign(objOf(49_998), { z });
  create(mixedWith([]));
  create(mixedWith([0]));
  refuses('too-large', () => create(mixedWith([0, 0])), 'mixed 100,001');
  // Huge sparse array length is refused without allocating or iterating it.
  refuses('too-large', () => create(new Array(2 ** 32 - 1)), 'sparse huge');
});

const mdRecordBytes = (body) =>
  encodeRecord(genesis({ kind: 'markdown', body })).bytes;
const mdManual = (escapedBody) => manualGenesis(`{"body":"${escapedBody}","kind":"markdown"}`);

test('Markdown UTF-8 byte boundary 524287/524288/524289 incl multibyte', () => {
  const fills = [
    ['ascii', (n) => 'a'.repeat(n)],
    ['2-byte', (n) => (n % 2 ? 'a' : '') + 'é'.repeat(Math.floor(n / 2))],
    ['3-byte', (n) => 'a'.repeat(n % 3) + '€'.repeat(Math.floor(n / 3))],
    ['4-byte', (n) => 'a'.repeat(n % 4) + '\u{1F600}'.repeat(Math.floor(n / 4))],
  ];
  for (const [name, make] of fills) {
    for (const n of [524_287, 524_288]) {
      const body = make(n);
      assert.equal(Buffer.byteLength(body, 'utf8'), n, `${name} fixture`);
      const bytes = mdRecordBytes(body);
      assert.equal(bytes.length, Buffer.byteLength(mdManual(body), 'utf8'), name);
      assert.ok(captureCreate({ documentId: DOC, content: { kind: 'markdown', body } }));
    }
    const over = make(524_289);
    assert.equal(Buffer.byteLength(over, 'utf8'), 524_289);
    refuses('too-large', () => captureContent({ kind: 'markdown', body: over }), `${name} 524289`);
    refuses('too-large', () => mdRecordBytes(over), `${name} 524289 encode`);
  }
  // Exact manual bytes at the boundary.
  const body = 'a'.repeat(524_288);
  assert.equal(mdRecordBytes(body).toString('utf8'), mdManual(body));
  assert.equal(decodeRecord(mdRecordBytes(body)).record.content.body, body);
  // UTF-16 length alone is not the measure: 262,144 two-byte chars is 524,288 bytes; one more is over.
  assert.ok(captureContent({ kind: 'markdown', body: 'é'.repeat(262_144) }));
  refuses('too-large', () => captureContent({ kind: 'markdown', body: 'é'.repeat(262_145) }), '2-byte over');
  // Escape expansion counts against the logical record bound instead (262,144 newlines are fine, 524,288 are not).
  assert.ok(mdRecordBytes('\n'.repeat(500_000)).length > 1_000_000);
  refuses('too-large', () => mdRecordBytes('\n'.repeat(524_288)), 'escaped expansion over record cap');
});

test('exact logical record size 1048575 / 1048576 / 1048577', () => {
  const manualFor = (s) => manualGenesis(manualJsonContent(`"${s}"`));
  const overhead = Buffer.byteLength(manualFor(''), 'utf8');
  assert.equal(overhead, 189); // hand count 11+54+52+42+15+14+1, independent of the encoder
  const forSize = (size) => 'a'.repeat(size - overhead);
  const MAX = 1_048_576;
  for (const size of [MAX - 1, MAX]) {
    const s = forSize(size);
    const manual = manualFor(s);
    assert.equal(Buffer.byteLength(manual, 'utf8'), size);
    const r = encodeRecord(genesis(jsonContent(s)));
    assert.equal(r.bytes.length, size);
    assert.equal(r.bytes.toString('utf8'), manual);
    assert.equal(r.ref.revisionId, sha(manual));
    assert.ok(captureCreate({ documentId: DOC, content: jsonContent(s) }));
    const back = decodeRecord(Buffer.from(manual, 'utf8'), r.ref);
    assert.equal(back.record.content.data, s);
  }
  const over = forSize(MAX + 1);
  assert.equal(Buffer.byteLength(manualFor(over), 'utf8'), MAX + 1);
  refuses('too-large', () => encodeRecord(genesis(jsonContent(over))), 'encode over');
  refuses('too-large', () => captureCreate({ documentId: DOC, content: jsonContent(over) }), 'create over');
  refuses('too-large', () => captureRecord(genesis(jsonContent(over))), 'record over');
  // Stored oversize bytes are corrupt, not too-large.
  refuses('corrupt', () => decodeRecord(Buffer.from(manualFor(over), 'utf8')), 'decode over');
  refuses('corrupt', () => decodeRecord(Buffer.alloc(MAX + 1, 0x20)), 'decode blank over');
  refuses('corrupt', () => decodeRecord(new Uint8Array(MAX * 4)), 'decode far over');

  // Same bound with a parent envelope (longer overhead), authored by hand.
  const h = 'ab'.repeat(32);
  const parentManual = (s) =>
    `{"content":${manualJsonContent(`"${s}"`)},"documentId":"${DOC}","format":"${FORMAT}","generation":2,"parent":{"documentId":"${DOC}","generation":1,"revisionId":"${h}"}}`;
  const ovr2 = Buffer.byteLength(parentManual(''), 'utf8');
  const parent = { documentId: DOC, revisionId: h, generation: 1 };
  const rec = (s) => ({ format: FORMAT, documentId: DOC, generation: 2, parent, content: jsonContent(s) });
  const atMax = 'b'.repeat(MAX - ovr2);
  assert.equal(encodeRecord(rec(atMax)).bytes.length, MAX);
  refuses('too-large', () => encodeRecord(rec(atMax + 'b')), 'child over');
  assert.ok(captureRevise({ documentId: DOC, expectedParent: parent, content: jsonContent(atMax) }));
  refuses('too-large', () => captureRevise({ documentId: DOC, expectedParent: parent, content: jsonContent(atMax + 'b') }), 'revise over');
  // Multibyte and escaped payloads reach the same limit by byte count, not by string length.
  const fillTo = (unit, unitBytes) => unit.repeat(Math.floor((MAX - overhead) / unitBytes));
  const euros = fillTo('€', 3);
  const rest = MAX - overhead - Buffer.byteLength(euros, 'utf8');
  assert.equal(encodeRecord(genesis(jsonContent(euros + 'a'.repeat(rest)))).bytes.length, MAX);
  refuses('too-large', () => encodeRecord(genesis(jsonContent(euros + 'a'.repeat(rest + 1)))), 'multibyte over');
  const quotes = '"'.repeat(Math.floor((MAX - overhead) / 2));
  assert.equal(encodeRecord(genesis(jsonContent(quotes))).bytes.length, overhead + 2 * quotes.length);
  refuses('too-large', () => encodeRecord(genesis(jsonContent(quotes + '"'.repeat(1 + (MAX - overhead - 2 * quotes.length)/2 | 0)))), 'escaped over');
});

test('oversized single key or string is refused bounded', () => {
  const t0 = process.memoryUsage().rss;
  const huge = 'k'.repeat(3_000_000);
  refuses('too-large', () => create({ [huge]: 1 }), 'key');
  refuses('too-large', () => create(huge), 'string value');
  refuses('too-large', () => create([huge]), 'string in array');
  refuses('too-large', () => captureContent({ kind: 'markdown', body: huge }), 'markdown');
  refuses('too-large', () => encodeRecord(genesis(jsonContent({ [huge]: 1 }))), 'encode key');
  // Escape-heavy single string, below the raw length cap but over after escaping.
  refuses('too-large', () => create('"'.repeat(600_000)), 'escape expansion');
  assert.ok(process.memoryUsage().rss - t0 < 200 * 1024 * 1024, 'no huge allocation for refusal');
  // canonicalBytes also bounds by itself (callers that bypass capture).
  refuses('too-large', () => canonicalBytes({ big: huge }), 'canonicalBytes bound');
});

// ---------------------------------------------------------------- H01 native brand discriminator
const BRANDS = [
  ['Map', () => new Map([['k', 1]]), types.isMap],
  ['Set', () => new Set(['v']), types.isSet],
  ['WeakMap', () => new WeakMap([[{}, 1]]), types.isWeakMap],
  ['WeakSet', () => new WeakSet([{}]), types.isWeakSet],
  ['Date', () => new Date(0), types.isDate],
  ['RegExp', () => /a/g, types.isRegExp],
  ['Promise', () => Promise.resolve(1), types.isPromise],
  ['Number object', () => Object(1), types.isNumberObject],
  ['Boolean object', () => Object(true), types.isBooleanObject],
  ['String object', () => Object('s'), types.isStringObject],
  ['BigInt object', () => Object(1n), types.isBigIntObject],
  ['Symbol object', () => Object(Symbol('s')), types.isSymbolObject],
  ['Uint8Array', () => new Uint8Array([1, 2, 3]), types.isUint8Array],
  ['Buffer', () => Buffer.from('abc'), (v) => Buffer.isBuffer(v) || types.isUint8Array(v)],
  ['ArrayBuffer', () => new ArrayBuffer(4), types.isArrayBuffer],
  ['SharedArrayBuffer', () => new SharedArrayBuffer(4), types.isSharedArrayBuffer],
  ['DataView', () => new DataView(new ArrayBuffer(4)), types.isDataView],
  ['Error', () => new Error('boom'), types.isNativeError],
  ['arguments', () => (function () { return arguments; })(1, 2), types.isArgumentsObject],
  ['Map iterator', () => new Map([[1, 2]]).entries(), types.isMapIterator],
  ['Set iterator', () => new Set([1]).values(), types.isSetIterator],
  ['generator', () => (function* () { yield 1; })(), types.isGeneratorObject],
];

test('H01: native brands refused as nested data with Object.prototype and null prototypes', () => {
  for (const [name, make, predicate] of BRANDS) {
    for (const [protoName, proto] of [['Object.prototype', Object.prototype], [null, null]]) {
      const fixture = make();
      const original = Object.getPrototypeOf(fixture);
      if (name !== 'arguments') assert.notEqual(original, proto, `${name}: fixture started with a native prototype`);
      Object.setPrototypeOf(fixture, proto);
      assert.equal(Object.getPrototypeOf(fixture), proto, `${name}: prototype replaced with ${protoName}`);
      assert.equal(predicate(fixture), true, `${name}: intrinsic brand predicate still true after prototype swap`);
      const label = `${name} / ${protoName}`;
      refuses('invalid-input', () => captureContent(jsonContent({ nested: fixture })), `${label} in object`);
      refuses('invalid-input', () => captureContent(jsonContent([fixture])), `${label} in array`);
      refuses('invalid-input', () => captureContent(jsonContent(fixture)), `${label} as data`);
      refuses('invalid-input', () => encodeRecord(genesis(jsonContent({ a: { b: [fixture] } }))), `${label} encode`);
    }
    // The unmodified native value is refused too.
    refuses('invalid-input', () => captureContent(jsonContent({ nested: make() })), `${name} native`);
  }
});

test('H01: module namespace object refused; External is source-inspected only', () => {
  // The namespace has an immutable null prototype, so no forced replacement is possible.
  assert.equal(types.isModuleNamespaceObject(root), true);
  assert.equal(Object.getPrototypeOf(root), null);
  refuses('invalid-input', () => captureContent(jsonContent(root)), 'namespace as data');
  refuses('invalid-input', () => captureContent(jsonContent({ ns: root })), 'namespace nested');
  refuses('invalid-input', () => captureContent(jsonContent([root])), 'namespace in array');
  // types.isExternal has no naturally constructible public fixture in plain Node; it is covered by
  // source inspection: rejectProxyAndNativeBrands in src/model.ts calls types.isExternal(value).
  assert.equal(types.isExternal({}), false);
});

test('H01: disguised Map/Set carrying valid DTO fields are refused', () => {
  const content = { kind: 'markdown', body: 'x' };
  const parent = { documentId: DOC, revisionId: 'ab'.repeat(32), generation: 1 };
  for (const proto of [Object.prototype, null]) {
    const map = new Map([[1, 2]]);
    Object.setPrototypeOf(map, proto);
    map.documentId = DOC;
    map.content = content;
    assert.equal(types.isMap(map), true);
    assert.equal(Object.getPrototypeOf(map), proto);
    assert.deepEqual(Object.keys(map).sort(), ['content', 'documentId']);
    refuses('invalid-input', () => captureCreate(map), 'Map as create DTO');

    const set = new Set([1]);
    Object.setPrototypeOf(set, proto);
    set.documentId = DOC;
    set.expectedParent = parent;
    set.content = content;
    assert.equal(types.isSet(set), true);
    assert.deepEqual(Object.keys(set).sort(), ['content', 'documentId', 'expectedParent']);
    refuses('invalid-input', () => captureRevise(set), 'Set as revise DTO');
    // A native-brand object smuggled as nested content / parent is refused as well.
    refuses('invalid-input', () => captureCreate({ documentId: DOC, content: Object.assign(new Map(), content) }), 'Map as content');
    refuses('invalid-input', () => captureRevise({ documentId: DOC, expectedParent: Object.assign(new Set(), parent), content }), 'Set as parent');
  }
  // Control: the same fields on ordinary objects are accepted.
  assert.ok(captureCreate({ documentId: DOC, content }));
  assert.ok(captureRevise({ documentId: DOC, expectedParent: parent, content }));
});

test('H01: Symbol.toStringTag accessor and throwing getter are never invoked', () => {
  let tagReads = 0;
  let throwReads = 0;
  const tagged = { a: 1 };
  Object.defineProperty(tagged, Symbol.toStringTag, {
    get() { tagReads += 1; return 'Map'; },
    enumerable: true,
    configurable: true,
  });
  assert.equal(Object.getPrototypeOf(tagged), Object.prototype);
  refuses('invalid-input', () => create(tagged), 'toStringTag accessor');
  refuses('invalid-input', () => create({ wrap: [tagged] }), 'toStringTag nested');
  const taggedNonEnum = { a: 1 };
  Object.defineProperty(taggedNonEnum, Symbol.toStringTag, { get() { tagReads += 1; return 'Map'; }, enumerable: false });
  refuses('invalid-input', () => create(taggedNonEnum), 'toStringTag non-enumerable accessor');
  const thrower = {};
  Object.defineProperty(thrower, 'boom', {
    get() { throwReads += 1; throw new Error('getter invoked'); },
    enumerable: true,
  });
  refuses('invalid-input', () => create(thrower), 'throwing getter');
  refuses('invalid-input', () => create({ deep: [thrower] }), 'throwing getter nested');
  const ctor = {};
  Object.defineProperty(ctor, 'constructor', { get() { throwReads += 1; throw new Error('constructor getter'); }, enumerable: true });
  refuses('invalid-input', () => create(ctor), 'throwing constructor accessor');
  assert.equal(tagReads, 0);
  assert.equal(throwReads, 0);
});

test('positive: ordinary dense arrays and objects accepted', () => {
  const dense = [1, 'two', [3, [4]], { five: [5] }, null, true];
  const c = create(dense);
  assert.deepEqual(JSON.parse(JSON.stringify(c.content.data)), dense);
  assert.ok(Array.isArray(c.content.data));
  assert.notEqual(c.content.data, dense, 'captured data is a copy');
  assert.equal(
    encodeRecord(genesis(jsonContent(dense))).bytes.toString('utf8'),
    manualGenesis(manualJsonContent('[1,"two",[3,[4]],{"five":[5]},null,true]')),
  );
  // Capturing copies: later caller mutation does not affect captured value.
  const live = { list: [1] };
  const snap = create(live);
  live.list.push(2);
  live.added = true;
  assert.deepEqual(JSON.parse(JSON.stringify(snap.content.data)), { list: [1] });
  // Revision-level sanity: captureRecord returns exact shape.
  const rec = captureRecord(genesis({ kind: 'markdown', body: 'hi' }));
  assert.deepEqual(Object.keys(rec).sort(), ['content', 'documentId', 'format', 'generation', 'parent']);
});
