// D04 physical design lab only. Decoded ordinary JSON values, not production parser,
// hostile JS capture, HTTP transport, SQL or a counterpart integration test.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hex = /^[0-9a-f]{64}$/;
const k = '12345678-1234-4234-8234-123456789abc';
const a = '12345678-1234-4234-8234-123456789abd';
const b = '12345678-1234-4234-8234-123456789abe';
const c = '12345678-1234-4234-8234-123456789abf';
const d = '12345678-1234-4234-8234-123456789ab0';
const byteLength = (v) => Buffer.byteLength(v, 'utf8');
const sha = (v) => createHash('sha256').update(v, 'utf8').digest('hex');
function shape(o, required, optional = []) {
  assert.ok(o && typeof o === 'object' && !Array.isArray(o));
  for (const key of required) assert.ok(Object.hasOwn(o, key));
  for (const key of Object.keys(o)) assert.ok(required.includes(key) || optional.includes(key));
}
function id(v) { assert.ok(typeof v === 'string' && uuid.test(v)); return v; }
function int(v, max) { assert.ok(Number.isSafeInteger(v) && v > 0 && v <= max); return v; }
function string(v, max, noNul = false) {
  assert.ok(typeof v === 'string' && v.length <= max && v.trim().length > 0);
  assert.ok(v.isWellFormed());
  if (noNul) assert.ok(!v.includes('\0'));
  return v;
}
function revision(o) {
  shape(o, ['scopeId','documentId','revisionId','generation']);
  assert.ok(typeof o.revisionId === 'string' && hex.test(o.revisionId));
  return [id(o.scopeId), id(o.documentId), o.revisionId, int(o.generation, Number.MAX_SAFE_INTEGER)];
}
function commitment(v) {
  let tuple;
  if (v.kind === 'opening.v1') {
    shape(v, ['kind','clientOperationId','source'], ['hints']); id(v.clientOperationId);
    const s = v.source;
    let source;
    if (s.kind === 'prompt') {
      shape(s, ['kind','prompt']); source = ['prompt',string(s.prompt,24000)];
    } else {
      assert.equal(s.kind, 'prepared'); shape(s,['kind','presetId','start'],['customPrompt']);
      source = ['prepared', string(s.presetId,200,true), revision(s.start), Object.hasOwn(s,'customPrompt') ? string(s.customPrompt,24000) : null];
    }
    let hints = null;
    if (Object.hasOwn(v,'hints')) {
      shape(v.hints,[],['storytellerProfile','worldInvention']);
      const p = Object.hasOwn(v.hints,'storytellerProfile') ? string(v.hints.storytellerProfile,160,true) : null;
      const w = Object.hasOwn(v.hints,'worldInvention') ? v.hints.worldInvention : null;
      if (Object.hasOwn(v.hints,'worldInvention')) assert.ok(['original','source-bound'].includes(w));
      hints = [p,w];
    }
    tuple = ['narrative.request.v1','opening.v1',source,hints];
  } else {
    assert.equal(v.kind,'decision.v1');
    shape(v,['kind','clientOperationId','campaignId','expectedSequence','sceneId','offerId','choiceId']); id(v.clientOperationId);
    tuple = ['narrative.request.v1','decision.v1',id(v.campaignId),int(v.expectedSequence,2048),id(v.sceneId),id(v.offerId),id(v.choiceId)];
  }
  const canonical = JSON.stringify(tuple);
  assert.ok(byteLength(canonical) <= (v.kind === 'opening.v1' ? 192*1024 : 2048));
  return {canonical,digest:sha(canonical)};
}
const opening = (prompt, extra={}) => ({kind:'opening.v1',clientOperationId:k,source:{kind:'prompt',prompt},...extra});
const prepared = (customPrompt) => ({kind:'opening.v1',clientOperationId:k,source:{kind:'prepared',presetId:'fixture',start:{scopeId:a,documentId:b,revisionId:'a'.repeat(64),generation:1},...(customPrompt === undefined ? {} : {customPrompt})}});
const choose = {kind:'decision.v1',clientOperationId:k,campaignId:a,expectedSequence:1,sceneId:b,offerId:c,choiceId:d};

test('fixed golden bytes, independent key and key order', () => {
  const expected = '["narrative.request.v1","opening.v1",["prompt","x\\r\\n雪"],null]';
  assert.equal(commitment(opening('x\r\n雪')).canonical,expected);
  assert.equal(commitment(opening('x\r\n雪')).digest, '877c60b4e727997843b1ced0be95e29f320f18e7c7f8aad926a65e3a0955a06b');
  assert.deepEqual(commitment({source:{prompt:'x\r\n雪',kind:'prompt'},clientOperationId:a,kind:'opening.v1'}),commitment(opening('x\r\n雪')));
});
test('all supported lengths and scalar Unicode including astral', () => {
  for (const n of [6000,6001,15000,24000]) {
    for (const text of ['a'.repeat(n),'雪'.repeat(n),'😀'.repeat(n/2)+(n%2?'a':'')]) {
      assert.equal(JSON.parse(commitment(opening(text)).canonical)[2][1],text);
      assert.equal(JSON.parse(commitment(prepared(text)).canonical)[2][3],text);
    }
  }
  assert.throws(()=>commitment(opening('a'.repeat(24001))));
  assert.throws(()=>commitment(prepared('a'.repeat(24001))));
  assert.throws(()=>commitment(opening('\ud800')));
  assert.throws(()=>commitment(opening('\udfff')));
  assert.throws(()=>commitment(opening('   ')));
});
test('maximum escape-heavy custom preset and hints fit compact wire and canonical bounds', () => {
  const r=prepared('\u0001'.repeat(24000));
  r.source.presetId='\u0001'.repeat(200);
  r.hints={storytellerProfile:'\u0001'.repeat(160),worldInvention:'source-bound'};
  const result=commitment(r);
  assert.ok(byteLength(JSON.stringify(r)) <= 192*1024);
  assert.ok(byteLength(result.canonical) > 128*1024);
  assert.ok(byteLength(result.canonical) <= 192*1024);
});
test('NUL and literal backslash escape distinct and lossless', () => {
  const nul=commitment(opening('a\0b')); const literal=commitment(opening('a\\u0000b'));
  assert.ok(!nul.canonical.includes('\0'));
  assert.equal(JSON.parse(nul.canonical)[2][1],'a\0b');
  assert.notEqual(nul.digest,literal.digest);
});
test('prepared identity and all supplied hint semantics bind', () => {
  const x=prepared('same'); const y=prepared('same'); y.source.start.scopeId=c;
  assert.notEqual(commitment(x).digest,commitment(y).digest);
  assert.notEqual(commitment(prepared()).digest,commitment(prepared('same')).digest);
  assert.notEqual(commitment(opening('same')).digest,commitment(opening('same',{hints:{}})).digest);
  assert.notEqual(commitment(opening('same',{hints:{worldInvention:'original'}})).digest,commitment(opening('same',{hints:{worldInvention:'source-bound'}})).digest);
  assert.notEqual(commitment(opening('same',{hints:{storytellerProfile:'a'}})).digest,commitment(opening('same',{hints:{storytellerProfile:'b'}})).digest);
});
test('unknown fields and invalid identifiers reject', () => {
  for (const o of [opening('x',{ownerId:'a'}),opening('x',{hints:{worldInvention:'wild'}}),opening('x',{hints:{storytellerProfile:null}}),opening('x',{hints:{storytellerProfile:'a\0'}}),{...choose,clientOperationId:'bad'},{...choose,expectedSequence:0},{...choose,expectedSequence:2049},{...choose,expectedSequence:1.5},{...choose,expectedSequence:-0}]) assert.throws(()=>commitment(o));
});
test('decision binds every command target, not client key', () => {
  for (const key of ['campaignId','sceneId','offerId','choiceId']) assert.notEqual(commitment(choose).digest,commitment({...choose,[key]:k}).digest);
  assert.notEqual(commitment(choose).digest,commitment({...choose,expectedSequence:2}).digest);
  assert.deepEqual(commitment(choose),commitment({...choose,clientOperationId:a}));
});
test('case, whitespace and Unicode sequence remain exact', () => {
  for (const [x,y] of [['x',' x'],['a\r\nb','a\nb'],['é','e\u0301'],['Story','story']]) assert.notEqual(commitment(opening(x)).digest,commitment(opening(y)).digest);
});
