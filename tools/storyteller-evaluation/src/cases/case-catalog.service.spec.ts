import { expect, test } from 'vitest';

import { makeAnswer } from '../../test/fixtures/playable-case.js';
import { CaseCatalogService } from './case-catalog.service.js';
import type { FolderEntry, PlayableCase } from './case.types.js';

const CASES = 'storyteller-evaluation/cases';
const PROFILES = 'storyteller/profiles';
const CONTENT = JSON.stringify({
  origin: 'SP-428',
  why: 'The lamp goes out',
  set: 'regression',
  heldOut: true,
  profile: 'novelist',
  prompt: 'A lamp.',
  steps: ['setup'],
  expect: [{ target: 'library', operator: 'unchanged' }],
});
const ANSWER = JSON.stringify([[{ calls: [{ name: 'submit', input: {} }] }]]);

/** The case of these two texts, as it is played. */
const LAMP: PlayableCase = {
  name: 'lamp',
  content: {
    origin: 'SP-428',
    why: 'The lamp goes out',
    set: 'regression',
    heldOut: true,
    profile: 'novelist',
    prompt: 'A lamp.',
    atHand: [],
    history: [],
    steps: ['setup'],
    expect: [{ target: 'library', operator: 'unchanged' }],
  },
  answer: [[{ calls: [{ name: 'submit', input: {} }] }]],
  documents: [],
  recordings: [],
};

function makeCaseEntries(name: string): FolderEntry[] {
  return [
    { path: name, kind: 'folder' },
    { path: `${name}/answers`, kind: 'folder' },
    { path: `${name}/answers/meets.json`, kind: 'file' },
    { path: `${name}/case.json`, kind: 'file' },
  ];
}

/** The catalog over these cases, one built-in Storyteller and these texts; any other read fails. */
function setup(entries: readonly FolderEntry[], texts: object) {
  const trees = new Map([
    [CASES, entries],
    [
      PROFILES,
      [
        { path: 'novelist', kind: 'folder' as const },
        { path: 'novelist/profile.json', kind: 'file' as const },
      ],
    ],
  ]);
  const readable = new Map<string, string>(Object.entries(texts));
  return {
    caseCatalogService: new CaseCatalogService({
      listTree: async (folder) =>
        await Promise.resolve([...required(trees, folder)]),
      readText: async (path) => await Promise.resolve(required(readable, path)),
    }),
  };
}

function required<Value>(
  values: ReadonlyMap<string, Value>,
  key: string,
): Value {
  const value = values.get(key);
  if (value === undefined) {
    throw new Error(`not expected: ${key}`);
  }
  return value;
}

test('EVL-9 EVL-10 every case is judged by itself, a held-out one too', async () => {
  const { caseCatalogService } = setup(
    [...makeCaseEntries('lamp'), ...makeCaseEntries('tower')],
    {
      [`${CASES}/lamp/case.json`]: CONTENT,
      [`${CASES}/lamp/answers/meets.json`]: ANSWER,
      [`${CASES}/tower/case.json`]: CONTENT.replace('novelist', 'poet'),
      [`${CASES}/tower/answers/meets.json`]: '[]',
    },
  );

  const checked = await caseCatalogService.checkCases();

  expect(checked).toStrictEqual([
    { kind: 'whole', case: LAMP },
    {
      kind: 'refused',
      name: 'tower',
      refusals: [
        'case.json: profile: "poet" is no built-in Storyteller',
        'answers/meets.json: has replies for 0 steps, and the case measures 1',
      ],
    },
  ]);
});

test('EVL-1 a case that is no folder is refused', async () => {
  const { caseCatalogService } = setup(
    [
      { path: 'lamp', kind: 'other' },
      { path: 'notes.md', kind: 'file' },
    ],
    {},
  );

  const checked = await caseCatalogService.checkCases();

  expect(checked).toStrictEqual([
    { kind: 'refused', name: 'lamp', refusals: ['is no folder'] },
    { kind: 'refused', name: 'notes.md', refusals: ['is no folder'] },
  ]);
});

test('EVL-1 a link in place of a file is refused and not followed', async () => {
  const { caseCatalogService } = setup(
    [
      { path: 'lamp', kind: 'folder' },
      { path: 'lamp/answers/meets.json', kind: 'file' },
      { path: 'lamp/case.json', kind: 'other' },
    ],
    { [`${CASES}/lamp/answers/meets.json`]: ANSWER },
  );

  const checked = await caseCatalogService.checkCases();

  expect(checked).toStrictEqual([
    {
      kind: 'refused',
      name: 'lamp',
      refusals: ['case.json: is a link, or no regular file'],
    },
  ]);
});

test('EVL-58 a case is read with its answer, its starting Library and its own prompt', async () => {
  const { caseCatalogService } = setup(
    [
      ...makeCaseEntries('bell'),
      { path: 'bell/instructions.md', kind: 'file' },
      { path: 'bell/library', kind: 'folder' },
      { path: 'bell/library/places', kind: 'folder' },
      { path: 'bell/library/places/Tower.md', kind: 'file' },
    ],
    {
      [`${CASES}/bell/case.json`]: CONTENT.replace('setup', 'opening'),
      [`${CASES}/bell/answers/meets.json`]: ANSWER,
      [`${CASES}/bell/instructions.md`]: 'Be brief.',
      [`${CASES}/bell/library/places/Tower.md`]: '# Tower',
    },
  );

  const checked = await caseCatalogService.checkCases();

  expect(checked).toStrictEqual([
    {
      kind: 'whole',
      case: {
        ...LAMP,
        name: 'bell',
        content: { ...LAMP.content, steps: ['opening'] },
        documents: [{ path: 'places/Tower.md', text: '# Tower' }],
        instructions: 'Be brief.',
      },
    },
  ]);
});

test('EVL-82 the recordings of a case are read by the numbers of their trials', async () => {
  const { caseCatalogService } = setup(
    [
      ...makeCaseEntries('lamp'),
      { path: 'lamp/recordings', kind: 'folder' },
      { path: 'lamp/recordings/10.json', kind: 'file' },
      { path: 'lamp/recordings/2.json', kind: 'file' },
    ],
    {
      [`${CASES}/lamp/case.json`]: CONTENT,
      [`${CASES}/lamp/answers/meets.json`]: ANSWER,
      [`${CASES}/lamp/recordings/10.json`]: JSON.stringify([makeAnswer()]),
      [`${CASES}/lamp/recordings/2.json`]: JSON.stringify([makeAnswer()]),
    },
  );

  const checked = await caseCatalogService.checkCases();

  expect(checked).toStrictEqual([
    {
      kind: 'whole',
      case: {
        ...LAMP,
        recordings: [
          { trial: 2, answers: [makeAnswer()] },
          { trial: 10, answers: [makeAnswer()] },
        ],
      },
    },
  ]);
});

test.each([
  { fault: 'no JSON', text: '[' },
  { fault: 'no list', text: JSON.stringify(makeAnswer()) },
  { fault: 'an empty list', text: '[]' },
  {
    fault: 'an unknown field',
    text: JSON.stringify([{ ...makeAnswer(), headers: {} }]),
  },
])('EVL-82 a recording that is $fault refuses its case', async ({ text }) => {
  const { caseCatalogService } = setup(
    [
      ...makeCaseEntries('lamp'),
      { path: 'lamp/recordings/1.json', kind: 'file' },
    ],
    {
      [`${CASES}/lamp/case.json`]: CONTENT,
      [`${CASES}/lamp/answers/meets.json`]: ANSWER,
      [`${CASES}/lamp/recordings/1.json`]: text,
    },
  );

  const checked = await caseCatalogService.checkCases();

  expect(checked).toStrictEqual([
    {
      kind: 'refused',
      name: 'lamp',
      refusals: ['recordings/1.json: is not a list of recorded answers'],
    },
  ]);
});

test.each(['recordings/one.json', 'recordings/0.json', 'recordings/1.txt'])(
  'EVL-82 %s is no file of a case',
  async (path) => {
    const { caseCatalogService } = setup(
      [...makeCaseEntries('lamp'), { path: `lamp/${path}`, kind: 'file' }],
      {
        [`${CASES}/lamp/case.json`]: CONTENT,
        [`${CASES}/lamp/answers/meets.json`]: ANSWER,
      },
    );

    const checked = await caseCatalogService.checkCases();

    expect(checked).toStrictEqual([
      {
        kind: 'refused',
        name: 'lamp',
        refusals: [`${path}: is no file of a case`],
      },
    ]);
  },
);
