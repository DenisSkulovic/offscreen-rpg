// Specification: what one turn is prepared with: the tools of the step's captured configuration
// (SP-54), its briefing (SP-53) and the bounds of its policy (SP-197).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import { createStorytellerServices } from '@offscreen/storyteller';
import { storyPassage, storyStep } from '../../../src/db/tables/progression.js';
import { TurnPreparationService } from '../../../src/writing-a-passage/turn-preparation.service.js';

const attempt = {
  attemptId: 'attempt',
  storyId: 'story',
  stepId: 'step',
  kind: 'continuation',
  mode: 'scripted',
  actorId: 'actor',
  operationId: 'operation',
  executionRef: 'run-1',
  startedAt: new Date(1_000),
  capMicrousd: 1,
} as const;

const bounds = {
  cap: '1',
  steps: 8,
  toolCalls: 40,
  tokens: 20_000,
  deadlineMs: 60_000,
};
const policy = {
  opening: { live: bounds, scripted: bounds },
  continuation: { live: bounds, scripted: { ...bounds, steps: 5 } },
};

async function prepare(
  skillVersionIds: readonly string[],
  {
    step = 'stored',
    basePassage = true,
  }: {
    readonly step?: 'stored' | 'missing';
    readonly basePassage?: boolean;
  } = {},
) {
  const capture = {
    libraryId: 'library',
    profile: { skillVersionIds },
    references: [],
  };
  const { db } = scriptedDatabase([
    {
      statement: 'from "story_step"',
      values: ['step'],
      answer: storedRows(
        step === 'stored' ? [storedRow(storyStep, { base: 2, capture })] : [],
      ),
    },
    {
      statement: 'from "story_passage"',
      values: ['story', 2],
      optional: step === 'missing',
      answer: storedRows(
        basePassage ? [storedRow(storyPassage, { library_edition: 7 })] : [],
      ),
    },
  ]);
  const opened: (readonly string[])[] = [];
  const service = new TurnPreparationService(
    db,
    policy,
    () =>
      Promise.resolve({ instructions: 'be brief', userInput: 'the choice' }),
    {
      openSkills: (executor, ids) => {
        opened.push(ids);
        return createStorytellerServices().pins.openSkills(executor, []);
      },
    },
  );
  const turn = await service.prepare(attempt, new AbortController().signal);
  return { turn, opened };
}

it('SP-54 skill tools are offered only when the captured profile has skills, from exactly those', async () => {
  const without = await prepare([]);
  assert.deepEqual(without.opened, []);
  const given = await prepare(['skill-1', 'skill-2']);
  assert.deepEqual(given.opened, [['skill-1', 'skill-2']]);
  const added = [...given.turn.names].filter(
    (name) => !without.turn.names.has(name),
  );
  assert.ok(added.length > 0);
  assert.ok(
    added.every((name) => name.includes('skill')),
    added.join(),
  );
  assert.ok(without.turn.names.has('submit'));
});

it('SP-53 SP-197 the turn has the briefing of its step and the bounds of its kind and mode', async () => {
  const { turn } = await prepare([]);
  assert.equal(turn.agent.instructions, 'be brief');
  assert.equal(turn.userInput, 'the choice');
  assert.equal(turn.limits.maxSteps, 5);
  assert.equal(turn.limits.maxToolAttempts, 40);
  // Counted from the start of the attempt.
  assert.equal(turn.limits.deadlineAt, 61_000);
});

it('SP-53 a step that is gone prepares no turn', async () => {
  await assert.rejects(
    prepare([], { step: 'missing' }),
    /the step does not exist/,
  );
});

it('SP-54 a step with no passage before it is prepared with the same tools', async () => {
  const opening = await prepare([], { basePassage: false });
  const later = await prepare([]);
  assert.deepEqual(opening.turn.names, later.turn.names);
});
