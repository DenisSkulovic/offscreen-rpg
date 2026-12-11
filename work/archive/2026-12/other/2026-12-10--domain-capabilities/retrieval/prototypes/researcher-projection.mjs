// RET-D01 design-only, synthetic response-shape discriminator. No SDK, SQL or provider.
import assert from 'node:assert/strict';
const bytes = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8');
const ref = (n, edition = 17) => ({
  view: 'maritime',
  collectionId: '00000000-0000-4000-8000-000000000001',
  edition,
  documentId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  versionId: `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`,
});
// Same outer tool-result shape as message-window.ts; not an invocation of that module.
const part = (name, value, id = 'c'.repeat(128)) => ({
  type: 'tool-result',
  toolCallId: id,
  toolName: name,
  output: { type: 'json', value },
});
const fits = (name, value) => bytes(part(name, value)) <= 4096;
const hits = Array.from({ length: 20 }, (_, i) => ({
  source: ref(i + 1),
  path: `navigation/Harbor records ${i + 1}.md`,
  title: `Harbor records ${i + 1}`,
  match: 'lexical',
}));
const page = (n) => ({
  hits: hits.slice(0, n),
  coverage: 'complete',
  nextCursor: 'fixture-cursor-'.padEnd(180, 'x'),
});
const body =
  '\ufeffMara: "The beacon".\\\r\n🚀 e\u0301\r\n' +
  'The old keeper recorded a bell before dawn.\r\n'.repeat(130);
const makeRead = (start, end) => ({
  source: ref(1),
  range: { start, end },
  text: body.slice(start, end),
  totalLength: body.length,
  ...(end < body.length ? { nextOffset: end } : {}),
});
// Illustrative simple fitting algorithm over code points, not proposed production complexity.
function read(start) {
  if (
    start > 0 &&
    /[\uD800-\uDBFF]/.test(body[start - 1]) &&
    /[\uDC00-\uDFFF]/.test(body[start])
  )
    throw Error('split-surrogate');
  if (!Number.isInteger(start) || start < 0 || start > body.length)
    throw Error('range');
  let end = start;
  for (const cp of body.slice(start)) {
    const next = end + cp.length;
    if (!fits('read_document_v1', makeRead(start, next))) break;
    end = next;
  }
  if (end === start && start < body.length) throw Error('budget');
  return makeRead(start, end);
}
const report = {
  findings: [
    {
      claim:
        'The bell preceded dawn; this does not establish who lit the beacon.',
      evidence: [{ source: ref(1), range: { start: 0, end: 22 } }],
    },
  ],
  uncertainties: ["No identified witness establishes the keeper's motive."],
};
// Count nodes/depth of JSON values as in context policy (values, not object keys).
function nodes(v) {
  return (
    1 +
    (v !== null && typeof v === 'object'
      ? Object.values(v).reduce((a, x) => a + nodes(x), 0)
      : 0)
  );
}
let pass = 0;
function check(label, fn) {
  fn();
  pass++;
  console.log('PASS:', label);
}
check('five compact leads fit full result part', () =>
  assert(fits('search_documents_v1', page(5))),
);
check('twenty compact leads exceed result part', () =>
  assert(!fits('search_documents_v1', page(20))),
);
check('five lead JSON node budget', () => assert(nodes(page(5)) <= 256));
check('payload-only fit can fail wrapped result', () => {
  const v = { text: 'x'.repeat(4000) };
  assert(bytes(v) <= 4096 && !fits('read_document_v1', v));
});
check('escaping affects actual serialized budget', () =>
  assert(
    bytes({ text: '"\\\r\n'.repeat(50) }) >
      Buffer.byteLength('"\\\r\n'.repeat(50)),
  ),
);
const first = read(0),
  second = read(first.nextOffset);
check('read bounds include serialized wrapper', () =>
  assert(fits('read_document_v1', first) && fits('read_document_v1', second)),
);
check('read starts with original BOM and preserves CRLF', () =>
  assert(first.text.startsWith('\ufeff') && first.text.includes('\r\n')),
);
check('read preserves supplementary and decomposed characters', () =>
  assert(first.text.includes('🚀 e\u0301')),
);
check('reject surrogate split', () =>
  assert.throws(() => read(body.indexOf('🚀') + 1), /split-surrogate/),
);
check('exact continuation reconstructs entire body', () => {
  let start = 0,
    all = '';
  while (start < body.length) {
    const p = read(start);
    all += p.text;
    start = p.range.end;
  }
  assert.equal(all, body);
});
check('compact child report fits and is a lead, not parent read', () =>
  assert(fits('research_v1', report) && !('parentRead' in report)),
);
check('ten maximal-size result parts alone exceed step fixture', () =>
  assert(10 * bytes(part('read_document_v1', first)) > 32768),
);
console.log(
  JSON.stringify({
    five_leads: bytes(part('search_documents_v1', page(5))),
    twenty_leads: bytes(part('search_documents_v1', page(20))),
    first_read_text_bytes: Buffer.byteLength(first.text),
    first_read_part: bytes(part('read_document_v1', first)),
    second_read_part: bytes(part('read_document_v1', second)),
    report_part: bytes(part('research_v1', report)),
    five_leads_nodes: nodes(page(5)),
  }),
);
console.log(
  `${pass}/${pass} checks passed; synthetic JSON/range fixture only. Actual Agents assembly, SDK, authority, relevance and model calls NOT RUN.`,
);
