// Specification: a submission the story could not store, or cannot read as a proposal, is refused
// before anything is read; a sound one is sealed once (SP-57, SP-61, SP-62, SP-204).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { RunningAttempt } from '../../../src/story/running-attempt.types.js';
import { StoryErased } from '../../../src/story/story-play.errors.js';
import type { ToolScope } from '../../../src/tools/story-tool.types.js';
import {
  PublicationService,
  type CheckedSubmission,
} from '../../../src/writing/publication/publication.service.js';
import { SubmitTool } from '../../../src/writing/publication/submit.tool.js';

const written = {
  title: 'Night',
  passage: { text: 'The tide turns.' },
  options: [{ label: 'Wait' }, { label: 'Go' }],
  publish: [],
  remove: [],
  atHand: [],
};

const attempt: RunningAttempt = {
  attemptId: 'attempt',
  storyId: 'story',
  stepId: 'step',
  kind: 'opening',
  mode: 'scripted',
  actorId: 'actor',
  operationId: 'operation',
  executionRef: 'run-1',
  startedAt: new Date(0),
  capMicrousd: 1,
};

const scope: ToolScope = {
  attempt,
  signal: new AbortController().signal,
  own: { collectionId: 'library', edition: 0 },
  references: [],
  skillVersionIds: [],
  nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
};

/** A dependency that nothing may ask. */
const untouched = (name: string) => () => {
  throw new Error(`${name} was asked`);
};

/** Publication as built, over dependencies that fail when read. */
const publication = new PublicationService(
  { publishSealed: untouched('attempts') },
  {
    findSealed: untouched('records'),
    findFileTextId: untouched('records'),
    savePassage: untouched('records'),
    findPassage: untouched('records'),
    countSpoilers: untouched('records'),
    saveDocumentClasses: untouched('records'),
  },
  {
    prepareText: untouched('texts'),
    isScopeErased: untouched('texts'),
    putTexts: untouched('texts'),
    readTexts: untouched('texts'),
  },
  { listLive: untouched('library'), readText: untouched('library') },
  { getEdition: untouched('managed'), commitEdition: untouched('managed') },
  {
    inTransaction: untouched('access'),
    readConfiguration: untouched('access'),
  },
);

interface Case {
  readonly checked?: CheckedSubmission | Error;
  readonly sealed?: boolean;
}

async function submit(input: object, given: Case = {}) {
  const seals: unknown[] = [];
  const { checked } = given;
  const tool = new SubmitTool(
    checked === undefined
      ? publication
      : {
          check: () =>
            checked instanceof Error
              ? Promise.reject(checked)
              : Promise.resolve(checked),
        },
    {
      seal: (id, proposal) => {
        seals.push([id, proposal]);
        return Promise.resolve(given.sealed ?? true);
      },
    },
    { listLive: untouched('workspace') },
  );
  const [binding] = await tool.bind(scope);
  assert.ok(binding);
  const { outcome, disposition } = await binding.invoke(input, {
    effectKey: 'turn:e0',
    signal: new AbortController().signal,
  });
  return { outcome, disposition, seals };
}

const sound: CheckedSubmission = {
  ok: true,
  proposal: {
    passage: written.passage,
    options: written.options,
    publish: [],
    remove: [],
    atHand: [],
  },
};

it('SP-62 text with a NUL character is named and refused, and nothing is read', async () => {
  const { outcome } = await submit({
    ...written,
    title: 'Night\0',
    passage: { text: 'The tide\0 turns.' },
  });
  assert.ok(outcome.kind === 'recoverable');
  assert.equal(outcome.code, 'invalid-proposal');
  assert.deepEqual(outcome.detail?.split('; ').sort(), [
    'passage.text: holds a NUL character',
    'title: holds a NUL character',
  ]);
});

it('SP-62 a submission that is no proposal at all is refused with what is wrong, and nothing is read', async () => {
  const { outcome } = await submit({ passage: 7 });
  assert.ok(outcome.kind === 'recoverable');
  assert.match(outcome.detail ?? '', /passage/);
});

it('SP-57 SP-61 a sound submission is sealed, and the seal is known to have applied', async () => {
  const made = await submit(written, { checked: sound });
  assert.deepEqual(made.outcome, { kind: 'ok', output: { sealed: true } });
  assert.deepEqual(made.disposition, {
    kind: 'known-applied',
    receiptRef: 'attempt',
  });
  assert.equal(made.seals.length, 1);
});

it('SP-204 an attempt that ended takes no submission', async () => {
  const { outcome } = await submit(written, { checked: sound, sealed: false });
  assert.equal(outcome.kind, 'failed');
  assert.equal(Reflect.get(outcome, 'code'), 'attempt-ended');
});

it('SP-204 SP-57 nothing of an erased story is sealed; a write refused unobserved is unknown', async () => {
  const made = await submit(written, { checked: new StoryErased('story') });
  assert.equal(made.outcome.kind, 'unknown');
  assert.deepEqual(made.seals, []);
});
