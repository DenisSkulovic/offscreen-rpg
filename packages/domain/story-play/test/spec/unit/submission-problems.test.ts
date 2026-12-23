// Specification: every reason a submission is returned for correction, in the words the Storyteller
// reads (SP-61, SP-62, SP-194, SP-231, SP-96), decided from the workspace and the Library as read.
// One submission through a whole attempt is proved in publication.integration.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateDigest } from '@offscreen/text-versioning';
import {
  everyProblem,
  heldFiles,
  passageProblems,
} from '../../../src/attempt/submission-problems.js';
import { nextStepProblems } from '../../../src/publication/next-input.js';
import {
  editionProblems,
  spoilerProblems,
  unstorableText,
} from '../../../src/publication/proposal-problems.js';
import {
  checkProposal,
  PASSAGE_UNITS,
  SPOILER_DOCUMENT_LIMIT,
  type Proposal,
} from '../../../src/schemas/proposal.js';

const documentOf = (n: number, text: string) => ({
  documentId: `00000000-0000-4000-8000-00000000000${String(n)}`,
  versionId: `00000000-0000-4000-8000-00000000001${String(n)}`,
  digest: calculateDigest(text),
});
const HARBOUR = 'The harbour.';
const state = {
  storyId: '00000000-0000-4000-8000-0000000000a1',
  actorId: '00000000-0000-4000-8000-0000000000a2',
  attemptId: '00000000-0000-4000-8000-0000000000a3',
  library: '00000000-0000-4000-8000-0000000000a4',
  edition: 1,
  live: new Map([
    ['world/a.md', documentOf(1, HARBOUR)],
    ['world/secret.md', documentOf(2, 'The keeper drowned.')],
  ]),
};
const files = new Map([
  ['n.md', 'A note.'],
  ['same.md', HARBOUR],
  ['nul.md', 'A\0note.'],
]);

const sound: Proposal = {
  passage: { text: 'Fog.' },
  options: [{ label: 'Wait' }, { label: 'Go' }],
  publish: [],
  remove: [],
  atHand: [],
};
const of = (parts: Partial<Proposal>): Proposal => ({ ...sound, ...parts });
const publishing = (path: string, file = 'n.md'): Partial<Proposal> => ({
  publish: [{ file, path, spoiler: false }],
});
const refused = (parts: Partial<Proposal>) =>
  editionProblems(state, of(parts), { passage: 'Fog.', files });

describe('what the Library would refuse', () => {
  const cases: readonly [string, Partial<Proposal>, RegExp][] = [
    [
      'a leading slash',
      publishing('/x.md'),
      /^publish\.0\.path "\/x\.md": must not start or end with/,
    ],
    [
      'a removed path that is no path',
      { remove: ['/x.md'] },
      /^remove\.0 .*: must not start or end with/,
    ],
    [
      'a kept path that is no path',
      { atHand: ['a\\b'] },
      /^atHand\.0 .*: must not contain a control character/,
    ],
    [
      'a title over 200 characters',
      publishing(`${'t'.repeat(198)}.md`),
      /^publish\.0\.path: the title, the last part of the path/,
    ],
    [
      'a path published and removed',
      { ...publishing('world/a.md'), remove: ['world/a.md'] },
      /^remove\.0: world\/a\.md is also published$/,
    ],
    [
      'a removed document kept at hand',
      { remove: ['world/a.md'], atHand: ['world/a.md'] },
      /^atHand\.0: there will be no document at world\/a\.md/,
    ],
    [
      'a path inside a document',
      publishing('world/a.md/child.md'),
      /world\/a\.md is a document, so it cannot also be the folder/,
    ],
    [
      'a text with a NUL',
      publishing('world/n.md', 'nul.md'),
      /^publish\.0\.file: holds a NUL character; write the file again without it$/,
    ],
    [
      'a copy of a document it keeps',
      publishing('other/copy.md', 'same.md'),
      /identical to the Library document world\/a\.md/,
    ],
  ];
  for (const [name, parts, words] of cases) {
    it(`SP-62 ${name} is refused by one problem that names it`, () => {
      const [problem, ...rest] = refused(parts);
      assert.deepEqual(rest, []);
      assert.match(problem ?? 'no problem', words);
    });
  }

  it('SP-62 a new, an unchanged, a moved and a removed document are taken', () => {
    for (const parts of [
      publishing('world/new.md'),
      publishing('world/a.md'),
      publishing('world/a.md', 'same.md'),
      { ...publishing('other/a.md', 'same.md'), remove: ['world/a.md'] },
      { remove: ['world/secret.md'], atHand: ['world/a.md'] },
    ]) {
      assert.deepEqual(refused(parts), []);
    }
  });

  it('SP-96 SP-62 the last spoiler document the Library may hold is taken and one more is refused; a revision and an ordinary document add none', () => {
    const spoiler = (path: string) =>
      of({ publish: [{ file: 'n.md', path, spoiler: true }] });
    const at = (held: number, proposal: Proposal) =>
      spoilerProblems(held, proposal, state.live).map((p) => p.split(':')[0]);
    const full = SPOILER_DOCUMENT_LIMIT;
    assert.deepEqual(at(full - 1, spoiler('new.md')), []);
    assert.deepEqual(at(full, spoiler('new.md')), ['spoiler-limit']);
    assert.deepEqual(at(full, spoiler('world/secret.md')), []);
    assert.deepEqual(at(full, of(publishing('new.md'))), []);
  });
});

describe('the files a proposal names', () => {
  it('SP-61 a leading slash or "./" names the workspace file of that path', () => {
    const proposal = of({
      passage: { file: '/passage.md' },
      publish: [{ file: './n.md', path: 'n.md', spoiler: false }],
    });
    assert.deepEqual(heldFiles(proposal, ['passage.md', 'n.md']), {
      readable: proposal,
      missing: [],
    });
  });

  it('SP-62 a missing passage file is named, and what is held is still read and checked', () => {
    const held = { file: 'n.md', path: 'n.md', spoiler: false };
    const checked = heldFiles(
      of({
        passage: { file: 'gone.md' },
        publish: [{ ...held, file: 'none.md' }, held],
      }),
      ['n.md'],
    );
    assert.deepEqual(checked.missing, [
      'gone.md: the workspace has no such file',
    ]);
    assert.deepEqual(checked.readable.publish, [held]);
    assert.ok('text' in checked.readable.passage);
    assert.deepEqual(passageProblems(checked.readable.passage.text), []);
  });

  it('SP-62 SP-194 an empty passage and one over the bound are named', () => {
    assert.deepEqual(passageProblems(''), ['passage: the passage is empty']);
    assert.deepEqual(passageProblems('x'.repeat(PASSAGE_UNITS)), []);
    assert.match(
      passageProblems('x'.repeat(PASSAGE_UNITS + 1))[0] ?? '',
      /^passage: a passage is at most 100000 characters/,
    );
  });
});

it('SP-62 every problem of form, workspace and Library is named in one refusal', () => {
  const submitted = {
    passage: { text: 'Fog.' },
    options: [{ label: 'Wait.' }],
    publish: [{ file: 'none.md', path: '/x.md', spoiler: false }],
    remove: ['gone.md'],
    atHand: [],
  };
  const checked = checkProposal(submitted);
  assert.ok(!checked.ok && checked.draft !== undefined);
  assert.deepEqual(unstorableText(checked.draft), []);
  const problems = everyProblem(
    checked.problems,
    editionProblems(state, checked.draft, { passage: 'Fog.', files }),
  );
  assert.equal(problems.length, 4, problems.join('\n'));
  assert.match(problems[0] ?? '', /^options: /);
  assert.deepEqual(problems.slice(1), [
    'publish.0.path "/x.md": must not start or end with "/" or contain an empty part',
    'remove.0: there is no document at gone.md',
    'none.md: the workspace has no such file',
  ]);
});

it('SP-62 a part refused for its form is not named twice', () => {
  assert.deepEqual(
    everyProblem(['passage: too long'], ['passage: is empty', 'n.md: missing']),
    ['passage: too long', 'n.md: missing'],
  );
});

describe('the input the next step could carry', () => {
  const next = {
    capture: { direction: 'A lighthouse.', references: [] },
    policy: { steps: 40, toolCalls: 80, tokens: 200_000 },
    atHand: [] as { path: string; text: string }[],
  };
  /** The bytes a refusal says the next step would be given. */
  const given = (problems: string[]) =>
    Number(/would be given (\d+) bytes/.exec(problems[0] ?? '')?.[1]);

  it('SP-231 the largest input that fits is taken, and one byte more is refused with its size and the bound', () => {
    const at = (length: number) =>
      nextStepProblems(next, sound.options, 'x'.repeat(length));
    const fits = 98_304 - (given(at(98_304)) - 98_304);
    assert.deepEqual(at(fits), []);
    assert.match(
      at(fits + 1)[0] ?? '',
      /^passage: the next step would be given 98305 bytes .* can take 98304/,
    );
  });

  it('SP-231 SP-62 an empty passage is judged by what else the next step is given', () => {
    assert.deepEqual(nextStepProblems(next, sound.options, ''), []);
    const heavy = { path: 'world/a.md', text: 'x'.repeat(98_304) };
    assert.match(
      nextStepProblems({ ...next, atHand: [heavy] }, sound.options, '')[0] ??
        '',
      /^atHand: /,
    );
  });

  it('SP-231 the option with the most bytes stands for the one chosen', () => {
    const size = (options: Proposal['options']) =>
      given(nextStepProblems(next, options, 'x'.repeat(98_304)));
    const long = { label: 'a'.repeat(100) };
    const heavy = { label: 'é'.repeat(80), risk: 'é'.repeat(10) };
    assert.equal(size([long, heavy]), size([heavy]));
    assert.ok(size([long, heavy]) > size([long]));
  });

  it('SP-231 documents at hand that would not fit are named as the part to shorten', () => {
    const text = 'x'.repeat(50_000);
    const atHand = ['world/a.md', 'world/b.md'].map((path) => ({ path, text }));
    const problems = (count: number) =>
      nextStepProblems(
        { ...next, atHand: atHand.slice(0, count) },
        sound.options,
        'Fog.',
      );
    assert.deepEqual(problems(1), []);
    assert.match(problems(2)[0] ?? '', /^atHand: .* can take 98304/);
  });
});
