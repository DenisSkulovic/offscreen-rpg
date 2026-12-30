// Specification: the proposal rules and the derived activity (VERIFICATION.md, Unit).
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { readSealedProposal, toActivity } from './proposal.rules.js';
import {
  loadProposalRules,
  type Option,
  type StorytellerTool,
} from '../../test/fixtures/target.js';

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

  it('SP-290 keeps the label and what is known of cost and risk as given, and needs only the label', async () => {
    const { checkProposal } = await loadProposalRules();
    const offered: Option[] = [
      { label: 'Climb the stair', risk: 'The third step is rotten.' },
      { label: 'Wait' },
    ];
    const checked = checkProposal({ ...base, options: offered });
    assert.ok(checked.ok, 'the options are accepted');
    assert.deepEqual(checked.proposal.options, offered);
    const unnamed = [{ risk: 'It is dark.' }, { label: 'Wait' }];
    assert.equal(checkProposal({ ...base, options: unnamed }).ok, false);
  });

  it('SP-193 bounds the passage at 100,000 UTF-16 code units', async () => {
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

  it('SP-193 bounds the documents at hand at 20', async () => {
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

  it('SP-342 takes a move with and without a file', async () => {
    const { checkProposal } = await loadProposalRules();
    const publish = [
      { from: 'a.md', path: 'b.md' },
      { file: 'c.md', from: 'c.md', path: 'd.md' },
    ];
    const result = checkProposal({ ...base, publish });
    assert.ok(result.ok, JSON.stringify(result));
    assert.deepEqual(result.proposal.publish, publish);
  });

  it('SP-292 refuses a document to publish with neither a file nor an earlier path', async () => {
    const { checkProposal } = await loadProposalRules();
    const result = checkProposal({ ...base, publish: [{ path: 'b.md' }] });
    assert.ok(!result.ok);
    assert.deepEqual(result.problems, [
      'publish.0: name the workspace file that holds the text, or from to move a document unchanged',
    ]);
  });

  it('SP-82 SP-342 a sealed proposal is read with its moves as it was stored', () => {
    const stored = {
      ...base,
      publish: [{ from: 'a.md', path: 'b.md' }],
    };
    assert.deepEqual(readSealedProposal(stored)?.publish, stored.publish);
  });

  it('SP-61 SP-62 refuses a document to publish with any field beyond its file and paths', async () => {
    const { checkProposal } = await loadProposalRules();
    const marked = checkProposal({
      ...base,
      publish: [{ file: 'a.md', path: 'world/a.md', spoiler: false }],
    });
    assert.ok(!marked.ok, 'an unknown field of a document is refused');
    assert.match(marked.problems.join(), /publish\.0.*spoiler/);
  });
});

describe('derived activity', () => {
  const cases: [StorytellerTool[], string][] = [
    [[], 'orienting'],
    [['library_search'], 'researching'],
    [['passage_search'], 'researching'],
    [['library_search', 'library_read'], 'reading'],
    [['passage_read'], 'reading'],
    [['library_read', 'write_file'], 'drafting'],
    [['write_file', 'edit_file'], 'revising'],
    [['write_file', 'library_read', 'write_file'], 'revising'],
    [['write_file', 'submit'], 'submitting'],
  ];
  for (const [calls, activity] of cases) {
    it(`SP-92 ${calls.join(', ') || 'no call'} shows ${activity}`, () => {
      assert.equal(toActivity(calls), activity);
    });
  }
});
