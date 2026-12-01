// D07/D09 design-only specimen. No D04 schema, actual HTTP, proxy or runtime proof.
import test from 'node:test';
import assert from 'node:assert/strict';
const cap = 196608;
function decode(bytes, limit = cap) {
  if (bytes.length > limit) throw Error('bytes');
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  if (text.charCodeAt(0) === 0xfeff) throw Error('bom');
  let quoted = false, escaped = false, budget = 1;
  const stack = [];
  for (const c of text) {
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '[' || c === '{') {
      stack.push(c === '[' ? ']' : '}');
      budget++;
      if (stack.length > 16) throw Error('depth');
    } else if (c === ']' || c === '}') {
      if (stack.pop() !== c) throw Error('nesting');
    } else if (c === ':' || c === ',') budget++;
    if (budget > 20000) throw Error('structure');
  }
  if (quoted || stack.length) throw Error('incomplete');
  const value = JSON.parse(text);
  const todo = [value];
  let nodes = 0;
  while (todo.length) {
    const v = todo.pop();
    if (++nodes > 10000) throw Error('nodes');
    if (v !== null && typeof v === 'object') {
      for (const key of Object.keys(v)) todo.push(v[key]);
    }
  }
  if (JSON.stringify(value) !== text) throw Error('compact');
  return value;
}
const b = x => Buffer.from(x,'utf8');
const enc = x => b(JSON.stringify(x));
const vectors = [
  ['24000 ASCII', 'x'.repeat(24000)],
  ['24000 BMP', '界'.repeat(24000)],
  ['12000 astral', '🦊'.repeat(12000)],
  ['control/NUL/quote/backslash/CRLF', 'x'+'\0'.repeat(23994)+'"\\\r\n '],
];
for (const [label,prompt] of vectors) test(label, () => {
  assert.equal(prompt.length, 24000);
  const body = { kind:'opening.v1', clientOperationId:'12345678-1234-4234-8234-123456789abc', source:{kind:'prompt',prompt}, hints:{storytellerProfile:'p'.repeat(160),worldInvention:'original'} };
  const wire = enc(body);
  assert.ok(wire.length <= cap);
  assert.deepEqual(decode(wire),body);
});
test('prepared framing with full escaped customization',()=>{
  const body={kind:'opening.v1',clientOperationId:'12345678-1234-4234-8234-123456789abc',source:{kind:'prepared',presetId:'\u0001'.repeat(200),start:{scopeId:'12345678-1234-4234-8234-123456789abc',documentId:'12345678-1234-4234-8234-123456789abc',revisionId:'a'.repeat(64),generation:Number.MAX_SAFE_INTEGER},customPrompt:'x'+'\0'.repeat(23999)},hints:{storytellerProfile:'\u0001'.repeat(160),worldInvention:'source-bound'}};
  assert.ok(enc(body).length <= cap);
  assert.deepEqual(decode(enc(body)),body);
});
for(const [label,raw] of [
  ['duplicate','{"a":1,"a":1}'],
  ['escaped duplicate','{"a":1,"\\u0061":2}'],
  ['nested duplicate','{"a":[{"x":1,"x":2}]}'],
  ['whitespace','{"a": 1}'],
  ['alternate escape','{"a":"\\u0061"}'],
  ['negative zero','{"a":-0}'],
  ['overflow number','{"a":1e999}'],
  ['trailing','{"a":1}x'],
  ['mismatched container','{"a": [1}'],
  ['unfinished string','{"a":"hello}'],
  ['nesting','['.repeat(17)+'0'+']'.repeat(17)],
  ['node cap','['+'0,'.repeat(10000)+'0]'],
  ['BOM','\ufeff{}'],
]) test('reject '+label,()=>assert.throws(()=>decode(b(raw))));
test('fatal UTF8',()=>assert.throws(()=>decode(Buffer.from([0x22,0xc0,0x80,0x22]))));
test('byte cap and +1 independent of DTO',()=>{
  assert.equal(decode(enc('x'.repeat(cap-2))).length,cap-2);
  assert.throws(()=>decode(enc('x'.repeat(cap-1))),/bytes/);
});
test('punctuation in strings is not structure',()=>{
  const v={s:'[{}],:\\"'.repeat(10000)};
  assert.deepEqual(decode(enc(v)),v);
});
test('URL constructor retains literal timestamp colons; URLSearchParams does not',()=>{
  const target='/api/application/v1/campaigns?limit=20&createdAt=2026-12-01T14:00:00.000Z&clientOperationId=12345678-1234-4234-8234-123456789abc';
  const url=new URL(target,'http://127.0.0.1:3000');
  assert.equal(url.pathname+url.search,target);
  assert.ok(url.searchParams.toString().includes('%3A'));
  assert.ok(Buffer.byteLength(target)<256);
});
