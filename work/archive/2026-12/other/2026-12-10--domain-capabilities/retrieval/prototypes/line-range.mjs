// RET-D01 design-only reference model. No application imports, database or provider.
import assert from 'node:assert/strict';
// Proposed one-based half-open line intervals. CRLF is one separator, LF and
// lone CR also delimit lines; separators belong to the preceding line.
// A trailing separator introduces an addressable empty final line.
function starts(text) {
  assert(text.isWellFormed(), 'invalid Unicode');
  const result = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\r') {
      if (text[i + 1] === '\n') i++;
      result.push(i + 1);
    } else if (text[i] === '\n') result.push(i + 1);
  }
  return result;
}
function lineRange(text, start, end) {
  const offsets = starts(text);
  assert(Number.isSafeInteger(start) && Number.isSafeInteger(end));
  assert(
    start >= 1 && start < end && end <= offsets.length + 1,
    'invalid range',
  );
  const from = offsets[start - 1],
    to = offsets[end - 1] ?? text.length;
  return { from, to, text: text.slice(from, to) };
}
function position(text, index) {
  assert(Number.isSafeInteger(index) && index >= 0 && index <= text.length);
  // Refuse the interior of a surrogate pair, including at a requested end.
  if (index && index < text.length) {
    const a = text.charCodeAt(index - 1),
      b = text.charCodeAt(index);
    assert(
      !(a >= 0xd800 && a <= 0xdbff && b >= 0xdc00 && b <= 0xdfff),
      'split surrogate',
    );
  }
  const s = starts(text);
  let line = 0;
  while (line + 1 < s.length && s[line + 1] <= index) line++;
  return { line: line + 1, columnUtf16: index - s[line] + 1 };
}
let n = 0;
function test(name, fn) {
  fn();
  n++;
  console.log('PASS:', name);
}
const body = '\uFEFF🚀 e\u0301\r\nBlue light\nSafe passage\rLast';
test('BOM, astral pair, decomposed accent and CRLF preserved', () =>
  assert.equal(lineRange(body, 1, 2).text, '\uFEFF🚀 e\u0301\r\n'));
test('second line exact UTF-16 span', () =>
  assert.deepEqual(lineRange(body, 2, 3), {
    from: 8,
    to: 19,
    text: 'Blue light\n',
  }));
test('lone CR line preserved', () =>
  assert.equal(lineRange(body, 3, 4).text, 'Safe passage\r'));
test('last line no newline', () =>
  assert.equal(lineRange(body, 4, 5).text, 'Last'));
test('full concatenated range reconstructs exact body', () =>
  assert.equal(lineRange(body, 1, 5).text, body));
test('empty document is one empty line', () =>
  assert.deepEqual(lineRange('', 1, 2), { from: 0, to: 0, text: '' }));
test('terminal newline creates empty final line', () =>
  assert.deepEqual(lineRange('a\n', 2, 3), { from: 2, to: 2, text: '' }));
test('invalid line bounds refuse', () => {
  assert.throws(() => lineRange(body, 0, 2));
  assert.throws(() => lineRange(body, 4, 6));
});
test('match coordinate UTF-16 not codepoint', () =>
  assert.deepEqual(position(body, body.indexOf('Blue')), {
    line: 2,
    columnUtf16: 1,
  }));
test('surrogate interior refused', () =>
  assert.throws(() => position(body, 2)));
test('malformed surrogate refused', () =>
  assert.throws(() => starts('\uD800')));
test('NUL retained by reference mapping, not silently normalized', () =>
  assert.equal(lineRange('a\0b', 1, 2).text, 'a\0b'));
const short = 'a\n'.repeat(49999) + 'a';
const prose =
  'The blue light appeared above the warehouse again.\n'.repeat(49999) +
  'The blue light appeared above the warehouse again.';
test('50k short lines fit current native byte ceiling', () => {
  assert.equal(starts(short).length, 50000);
  assert(Buffer.byteLength(short) <= 524288);
});
test('50k prose lines exceed current native byte ceiling', () => {
  assert.equal(starts(prose).length, 50000);
  assert(Buffer.byteLength(prose) > 524288);
});
console.log(
  JSON.stringify({
    checks: n,
    shortBytes: Buffer.byteLength(short),
    proseBytes: Buffer.byteLength(prose),
    nativeMaxBytes: 524288,
  }),
);
