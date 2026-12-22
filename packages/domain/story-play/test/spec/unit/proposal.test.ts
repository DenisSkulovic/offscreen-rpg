// Specification: the proposal rules and the derived activity (VERIFICATION.md, Unit).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  loadProposalRules,
  type Option,
  type StorytellerTool,
} from '../target.js';

const two: Option[] = [{ label: 'Wait' }, { label: 'Go' }];
const base = {
  passage: { text: 'The lamp gutters.' },
  options: two,
  publish: [],
  remove: [],
  atHand: [],
};

function options(count: number): Option[] {
  return Array.from({ length: count }, (_, i) => ({
    label: `Option ${String(i + 1)}`,
  }));
}

describe('proposal bounds', () => {
  it('SP-192 accepts 2 and 5 options and refuses 1 and 6 as correctable', async () => {
    const { checkProposal } = await loadProposalRules();
    assert.equal(checkProposal({ ...base, options: options(2) }).ok, true);
    assert.equal(checkProposal({ ...base, options: options(5) }).ok, true);
    assert.equal(checkProposal({ ...base, options: options(1) }).ok, false);
    assert.equal(checkProposal({ ...base, options: options(6) }).ok, false);
  });

  it('SP-193 bounds an option label at 120 characters and its cost and risk at 500', async () => {
    const { checkProposal } = await loadProposalRules();
    const at = (label: string, risk?: string) =>
      checkProposal({
        ...base,
        options: [
          { label, ...(risk === undefined ? {} : { risk }) },
          { label: 'Go' },
        ],
      }).ok;
    assert.equal(at('x'.repeat(120), 'r'.repeat(500)), true);
    assert.equal(at('x'.repeat(121)), false);
    assert.equal(at('x', 'r'.repeat(501)), false);
    assert.equal(at(''), false);
  });

  it('SP-194 bounds the passage at 100,000 UTF-16 code units', async () => {
    const { checkProposal } = await loadProposalRules();
    assert.equal(
      checkProposal({ ...base, passage: { text: 'a'.repeat(100_000) } }).ok,
      true,
    );
    assert.equal(
      checkProposal({ ...base, passage: { text: 'a'.repeat(100_001) } }).ok,
      false,
    );
    // A non-BMP character counts as two code units.
    assert.equal(
      checkProposal({ ...base, passage: { text: `${'a'.repeat(99_999)}😀` } })
        .ok,
      false,
    );
  });

  it('SP-195 bounds the documents at hand at 20', async () => {
    const { checkProposal } = await loadProposalRules();
    const paths = (n: number) =>
      Array.from({ length: n }, (_, i) => `notes/${String(i)}.md`);
    assert.equal(checkProposal({ ...base, atHand: paths(20) }).ok, true);
    assert.equal(checkProposal({ ...base, atHand: paths(21) }).ok, false);
  });

  it('SP-61 SP-62 refuses a proposal with an unknown field or no passage, naming the problem', async () => {
    const { checkProposal } = await loadProposalRules();
    const unknown = checkProposal({ ...base, ending: true });
    assert.ok(!unknown.ok, 'an unknown field is refused');
    assert.notEqual(unknown.problems.length, 0);
    const empty = checkProposal({ ...base, passage: { text: '' } });
    assert.equal(empty.ok, false);
  });

  it('SP-62 refuses text the story cannot store, naming the field', async () => {
    const { checkProposal } = await loadProposalRules();
    for (const [bad, field] of [
      [{ title: 'a\u0000' }, 'title'],
      [{ passage: { text: 'a\ud800' } }, 'passage.text'],
      [{ options: [{ label: 'a\u0000' }, { label: 'b' }] }, 'options.0.label'],
    ] as const) {
      const result = checkProposal({ ...base, ...bad });
      assert.ok(!result.ok, field);
      assert.ok(result.problems.some((p) => p.startsWith(`${field}: `)));
    }
  });

  it('SP-61 keeps the title optional and the passage as Markdown, exactly', async () => {
    const { checkProposal } = await loadProposalRules();
    const text = '# Night\n\n*The lamp* gutters.\u0000\u{1F600}';
    const result = checkProposal({
      ...base,
      title: 'Night',
      passage: { text },
    });
    assert.ok(result.ok);
    assert.deepEqual(result.proposal.passage, { text });
    assert.equal(result.proposal.title, 'Night');
  });

  it('SP-63 publishes a new document as spoiler-sensitive unless classified ordinary', async () => {
    const { checkProposal } = await loadProposalRules();
    const result = checkProposal({
      ...base,
      publish: [
        { file: 'a.md', path: 'secrets/a.md' },
        { file: 'b.md', path: 'world/b.md', spoiler: false },
      ],
    });
    assert.ok(result.ok);
    assert.deepEqual(
      result.proposal.publish.map((p) => p.spoiler),
      [true, false],
    );
  });
});

describe('derived activity', () => {
  const cases: [StorytellerTool[], string][] = [
    [[], 'orienting'],
    [['library_search'], 'researching'],
    [['library_search', 'library_read'], 'reading'],
    [['passage_read'], 'reading'],
    [['library_read', 'write_file'], 'drafting'],
    [['write_file', 'edit_file'], 'revising'],
    [['write_file', 'library_read', 'write_file'], 'revising'],
    [['write_file', 'submit'], 'submitting'],
  ];
  for (const [calls, activity] of cases) {
    it(`SP-92 ${calls.join(', ') || 'no call'} shows ${activity}`, async () => {
      const { activityOf } = await loadProposalRules();
      assert.equal(activityOf(calls), activity);
    });
  }
});
