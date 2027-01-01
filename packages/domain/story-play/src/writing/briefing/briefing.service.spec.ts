// Specification: what one attempt's Storyteller is told and given: the step's captured
// configuration, the passage and choice it continues from, and the tool scope (SP-52 to SP-54).
// Every dependency is a stub.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { RunningAttempt } from '../../story/running-attempt.types.js';
import type { ExecutionPolicy } from '../../story/story-play.types.js';
import type { BriefingRepository } from './briefing.repository.js';
import { BriefingService } from './briefing.service.js';

const attempt: RunningAttempt = {
  attemptId: 'attempt',
  storyId: 'story',
  stepId: 'step',
  base: 0,
  kind: 'continuation',
  mode: 'scripted',
  actorId: 'actor',
  operationId: 'operation',
  executionRef: 'run',
  startedAt: new Date(0),
  capMicrousd: 1,
};

const step = {
  cap: '10',
  steps: 40,
  toolCalls: 80,
  tokens: 200_000,
  deadlineMs: 1000,
};
/** Each kind and mode has its own limits, told apart by their steps. */
const limits = (steps: number) => ({ ...step, steps });
const policy: ExecutionPolicy = {
  setup: { live: limits(5), scripted: limits(6) },
  opening: { live: limits(1), scripted: limits(2) },
  continuation: { live: limits(3), scripted: limits(4) },
};

interface Case {
  readonly missing?: 'step' | 'passage' | 'text';
  readonly revision?: number;
  readonly ownPrompt?: false;
  readonly base?: number;
  readonly setup?: number;
  /** What the latest passage's row holds as its scene. */
  readonly scene?: unknown;
  /** What each step may spend in tool calls; 80 by default. */
  readonly toolCalls?: number;
}

function serviceOver(given: Case = {}, captured = { count: 0 }) {
  const records: Pick<BriefingRepository, keyof BriefingRepository> = {
    findStep: () =>
      Promise.resolve(
        given.missing === 'step'
          ? undefined
          : {
              base: given.base ?? 2,
              revision: given.revision ?? 7,
              capture: {
                libraryId: 'library',
                profile: { skillVersionIds: ['skill'] },
                references: [
                  { collectionId: 'lore', edition: 3, alias: 'Lore' },
                ],
              },
            },
      ),
    findLatestPassage: () =>
      Promise.resolve(
        given.missing === 'passage'
          ? undefined
          : {
              storyId: 'story',
              number: 2,
              title: '',
              textId: 'text',
              options: [{ label: 'Wait' }, { label: 'Go' }],
              profileRevision: 1,
              libraryEdition: 5,
              atHand: [],
              scene: given.scene ?? null,
              ends: false,
              stepId: 'previous',
              publishedAt: '2026-12-01',
            },
      ),
    findChoice: () => Promise.resolve(1),
  };
  const { db } = scriptedDatabase();
  return new BriefingService(
    records,
    {
      readText: () =>
        Promise.resolve(
          given.missing === 'text' ? undefined : 'The tide turns.',
        ),
    },
    {
      // Passage 0 is the current setup, where the story has one; passage 2 is at edition 5.
      readAtHand: (_storyId, passage) =>
        Promise.resolve(
          passage === 0 && given.setup === undefined
            ? []
            : [{ path: 'world/a.md', text: 'Harbour.' }],
        ),
      readEdition: (_storyId, passage) =>
        Promise.resolve(passage === 0 ? given.setup : 5),
    },
    {
      inTransaction: (work) => db.transaction(work),
      readConfiguration: (_tx, _storyId, revision) => {
        captured.count += 1;
        return Promise.resolve({
          storyId: 'story',
          configurationRevision: 7,
          libraryId: 'library',
          direction: `A lighthouse, as of ${String(revision)}.`,
          storytellerPrompt:
            given.ownPrompt === false ? null : 'Narrate in verse.',
          profile: {
            profileId: 'profile',
            revisionId: 'revision',
            revision: 1,
            body: 'The profile.',
            skillVersionIds: ['skill'],
          },
          references: [],
        });
      },
    },
    given.toolCalls === undefined
      ? policy
      : {
          ...policy,
          continuation: {
            live: limits(3),
            scripted: { ...limits(4), toolCalls: given.toolCalls },
          },
        },
  );
}

it('SP-52 SP-335 a step whose story got newer settings goes on, on those it was opened with', async () => {
  const { userInput } = await serviceOver({ revision: 6 }).compose(attempt);
  assert.match(userInput, /A lighthouse, as of 6\./);
});

it('SP-234 the captured configuration is read once, for the briefing alone', async () => {
  const captured = { count: 0 };
  const service = serviceOver({}, captured);
  await service.readToolScope(attempt);
  assert.equal(captured.count, 0);
  await service.compose(attempt);
  assert.equal(captured.count, 1);
});

it('SP-54 the tools see the Library as of the base passage, the references and the skills', async () => {
  assert.deepEqual(await serviceOver().readToolScope(attempt), {
    own: { collectionId: 'library', edition: 5 },
    references: [{ collectionId: 'lore', edition: 3, alias: 'Lore' }],
    skillVersionIds: ['skill'],
    nextPolicy: limits(4),
    mode: 'scripted',
  });
});

it('SP-53 the briefing carries the captured words, the passage, the choice and the documents at hand', async () => {
  const briefing = await serviceOver().compose(attempt);
  assert.match(briefing.instructions, /Narrate in verse\./);
  for (const part of [/The tide turns\./, /Go/, /Harbour\./]) {
    assert.match(briefing.userInput, part);
  }
  assert.deepEqual(briefing.limits, limits(4));
});

it('SP-53 SP-11 a story without its own storyteller prompt is written with the profile’s instructions, word for word', async () => {
  const { instructions } = await serviceOver({ ownPrompt: false }).compose(
    attempt,
  );
  assert.ok(instructions.endsWith('Writer profile:\nThe profile.'));
});

it('SP-475 the briefing names its fixed text, the revision of the profile and a digest of the story’s own prompt', async () => {
  const { instructionIds } = await serviceOver().compose(attempt);
  const { fixed, ...named } = instructionIds;
  assert.match(fixed ?? '', /^[0-9a-f]{64}$/);
  assert.deepEqual(named, {
    profile: 'revision',
    storytellerPrompt:
      '8e782fe53ced18cb823916eacf9cf472d7d2b7826bbea472e731a507d14d22db',
  });
});

it('SP-475 a story without its own storyteller prompt names none', async () => {
  const { instructionIds } = await serviceOver({ ownPrompt: false }).compose(
    attempt,
  );
  assert.deepEqual(Object.keys(instructionIds).sort(), ['fixed', 'profile']);
});

it('SP-475 another limit that is told changes the fixed text alone, and another Story Prompt changes nothing', async () => {
  const named = async (given: Case) =>
    (await serviceOver(given).compose(attempt)).instructionIds;
  const first = await named({});
  const { fixed, ...others } = await named({ toolCalls: 79 });
  assert.notEqual(fixed, first.fixed);
  assert.deepEqual({ ...others, fixed: first.fixed }, first);
  assert.deepEqual(await named({ revision: 6 }), first);
});

it('SP-53 a step or a passage that cannot be read is an error', async () => {
  await assert.rejects(
    serviceOver({ missing: 'step' }).readToolScope(attempt),
    /the step does not exist/,
  );
  await assert.rejects(
    serviceOver({ missing: 'step' }).compose(attempt),
    /the step to orient does not exist/,
  );
  await assert.rejects(
    serviceOver({ missing: 'passage' }).compose(attempt),
    /no passage to continue from/,
  );
  await assert.rejects(
    serviceOver({ missing: 'text' }).compose(attempt),
    /cannot be read/,
  );
});

it('SP-197 a step is given its own kind’s and mode’s limits, and what follows it is a continuation', async () => {
  const opening = { ...attempt, kind: 'opening', mode: 'live' } as const;
  assert.deepEqual((await serviceOver().compose(opening)).limits, limits(1));
  assert.deepEqual(
    (await serviceOver().readToolScope(opening)).nextPolicy,
    limits(3),
  );
});

it('SP-360 the Storyteller of a setup is given its own Library as empty, and its references', async () => {
  const scope = await serviceOver().readToolScope({
    ...attempt,
    kind: 'setup',
  });
  assert.deepEqual(scope.own, { collectionId: 'library', edition: 0 });
  assert.deepEqual(scope.references, [
    { collectionId: 'lore', edition: 3, alias: 'Lore' },
  ]);
});

it('SP-362 what a setup keeps at hand must fit what the first passage may spend', async () => {
  const scope = await serviceOver().readToolScope({
    ...attempt,
    kind: 'setup',
  });
  assert.deepEqual(scope.nextPolicy, limits(2));
});

it('SP-360 SP-359 a setup is told its task, that its Library is empty and nothing of a passage', async () => {
  const { userInput, limits } = await serviceOver().compose({
    ...attempt,
    kind: 'setup',
  });
  assert.match(userInput, /<setup-task>/);
  assert.match(userInput, /the story's own Library is still empty/);
  assert.doesNotMatch(userInput, /last-passage|Harbour/);
  assert.equal(limits.steps, 6);
});

/** The opening step: its base is passage 0. */
const atBeginning = { ...attempt, kind: 'opening' } as const;

it('SP-371 the opening after a setup has its Library and its documents at hand, and its own task', async () => {
  const service = serviceOver({ base: 0, setup: 4 });
  const scope = await service.readToolScope(atBeginning);
  assert.deepEqual(scope.own, { collectionId: 'library', edition: 4 });
  const { userInput } = await service.compose(atBeginning);
  assert.match(userInput, /Harbour\./);
  assert.match(userInput, /chosen with the setup/);
});

it('SP-371 the opening of a story without a setup has an empty Library and the task that writes it', async () => {
  const service = serviceOver({ base: 0 });
  const scope = await service.readToolScope(atBeginning);
  assert.deepEqual(scope.own, { collectionId: 'library', edition: 0 });
  const { userInput } = await service.compose(atBeginning);
  assert.match(userInput, /First prepare the foundation of the story/);
  assert.doesNotMatch(userInput, /Harbour|chosen with the setup/);
});

it('SP-407 the briefing says which passage is being written, the same on a retry, and none in a setup', async () => {
  const told = async (given: Case, asked: RunningAttempt) =>
    (await serviceOver(given).compose(asked)).userInput;
  // The latest passage is number 2.
  const continuation = await told({}, attempt);
  assert.match(continuation, /You are writing passage 3\./);
  assert.match(continuation, /the last passage above is passage 2\./);
  assert.equal(
    await told({}, { ...attempt, attemptId: 'retry' }),
    continuation,
  );
  for (const setup of [undefined, 4]) {
    assert.match(
      await told({ base: 0, ...(setup && { setup }) }, atBeginning),
      /You are writing passage 1, the first of this story\./,
    );
  }
  assert.doesNotMatch(
    await told({}, { ...attempt, kind: 'setup' }),
    /You are writing passage/,
  );
});
const scene = {
  base: '#18232c',
  second: '#49535c',
  light: '#c79b62',
  direction: 'above',
  spread: 'focused',
  haze: 'faint',
  texture: 'rough',
};

it('SP-397 a continuation is told the current look in one line of limited length', async () => {
  const lines = async (given: Case, asked: RunningAttempt = attempt) =>
    (await serviceOver(given).compose(asked)).userInput
      .split('\n')
      .filter((line) => line.includes('Scene of the last passage'));
  assert.deepEqual(await lines({ scene: { format: 1, ...scene } }), [
    `Scene of the last passage: ${JSON.stringify(scene)}`,
  ]);
  // None, and one that this version does not know, are neutral.
  for (const stored of [undefined, { format: 2, ...scene }]) {
    assert.deepEqual(await lines({ scene: stored }), [
      'Scene of the last passage: "neutral"',
    ]);
  }
  assert.deepEqual(await lines({ base: 0 }, atBeginning), []);
  assert.deepEqual(await lines({}, { ...attempt, kind: 'setup' }), []);
});
