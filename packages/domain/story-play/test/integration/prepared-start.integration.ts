// Specification: a story begun from a starter's prepared setup (SP-443 to SP-450), against the
// database. The starters are handed over by the test, as the host hands them over.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  provision,
  settingUp,
  submitting,
  type Harness,
  type Participant,
} from '../fixtures/harness.js';
import { snapshot } from '../fixtures/stored-data.js';
import { isRefusal, type Result, type StartInput } from '../fixtures/target.js';

const PROMPT = 'A lighthouse keeper finds a door.';
const KEEPER = { path: 'people/keeper.md', text: 'Ada keeps the light.' };
const TIDES = { path: 'tides.md', text: 'High water at six.' };

const lighthouse = {
  text: PROMPT,
  setup: { documents: [KEEPER, TIDES], atHand: [KEEPER.path] },
};
interface Starter {
  readonly text: string;
  readonly setup?: {
    readonly documents: { path: string; text: string }[];
    readonly atHand: string[];
  };
}
const shelf = new Map<string, Starter>();

function restock(): void {
  shelf.clear();
  shelf.set('lighthouse', lighthouse);
  shelf.set('bare', { text: PROMPT });
  shelf.set('huge', {
    text: PROMPT,
    setup: {
      documents: [{ path: 'huge.md', text: 'x'.repeat(100_000) }],
      atHand: ['huge.md'],
    },
  });
  shelf.set('unpublishable', {
    text: PROMPT,
    setup: { documents: [{ path: 'a:b.md', text: 'Fog.' }], atHand: [] },
  });
}

let h: Harness;
beforeAll(async () => {
  restock();
  h = await provision({
    starters: { getTemplate: (key) => shelf.get(key) },
  });
});
afterAll(async () => {
  await h.cleanup();
});

const fromStarter = (changed: Partial<StartInput> = {}): StartInput => ({
  clientKey: randomUUID(),
  mode: 'scripted',
  prompt: PROMPT,
  starter: 'lighthouse',
  ...changed,
});

function done<T extends object>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused with ${result.refused}`);
  }
  return result;
}

async function begun(owner: Participant, changed: Partial<StartInput> = {}) {
  restock();
  const input = fromStarter(changed);
  const { storyId, stepId } = done(await h.play.start(owner, input));
  return { input, storyId, stepId };
}

const setupOf = async (owner: Participant, storyId: string) => {
  const { setup } = done(await h.play.readStory(owner, storyId));
  assert.ok(setup, 'the story has not begun');
  return setup;
};

const documentsOf = async (owner: Participant, storyId: string) => {
  const library = done(
    await h.play.readLibrary(owner, { storyId, passage: 0 }),
  );
  return library.items.map(({ path, atHand }) => [path, atHand]);
};

async function refusesAndKeepsNothing(
  owner: Participant,
  input: StartInput,
  refused: string,
): Promise<void> {
  const before = await snapshot(h);
  assert.deepEqual(await h.play.start(owner, input), { refused });
  assert.deepEqual(await snapshot(h), before);
}

describe('a start that names a starter', () => {
  it('SP-443 SP-444 saves the story set up, with no attempt and no Usage operation, and launches nothing', async () => {
    const owner = await h.participant();
    const launched = h.started.length;
    const operations = async () =>
      await h.rows('select count(*)::int as opened from usage_operation');
    const before = await operations();
    const { input, storyId, stepId } = await begun(owner);
    assert.deepEqual(await operations(), before);

    assert.equal(h.started.length, launched);
    assert.ok(h.notices.includes(storyId));
    assert.deepEqual(
      await h.rows(
        `select s.kind, s.setup_number, s.configuration_revision, a.id as attempt
           from story_step s left join story_attempt a on a.step_id = s.id
          where s.story_id = $1`,
        [storyId],
      ),
      [
        {
          kind: 'setup',
          setup_number: 1,
          configuration_revision: 1,
          attempt: null,
        },
      ],
    );
    assert.equal(
      (await h.play.readStart(owner, input.clientKey)).state,
      'set_up',
    );
    assert.deepEqual(await setupOf(owner, storyId), {
      current: 1,
      decisionOpen: false,
      commands: {
        requestSetup: { stepId, revision: 1 },
        changePrompt: { revision: 1 },
        beginStory: { setup: 1, revision: 1 },
      },
    });
    assert.deepEqual(await documentsOf(owner, storyId), [
      [KEEPER.path, true],
      [TIDES.path, false],
    ]);
  });

  it.each(['gone', 'bare'])(
    'SP-443 the starter %s is refused with starter_unavailable, nothing is kept and the key stays free',
    async (starter) => {
      const owner = await h.participant();
      restock();
      const input = fromStarter({ starter });
      await refusesAndKeepsNothing(owner, input, 'starter_unavailable');
      done(await h.play.start(owner, { ...input, starter: 'lighthouse' }));
    },
  );

  it('SP-444 a setup that cannot be saved leaves nothing of the story', async () => {
    const owner = await h.participant();
    restock();
    const before = await snapshot(h);
    await assert.rejects(
      h.play.start(owner, fromStarter({ starter: 'unpublishable' })),
    );
    assert.deepEqual(await snapshot(h), before);
  });

  it('SP-445 a spent allowance and a freeze do not refuse it; the first passage is refused by them', async () => {
    for (const [block, refused] of [
      [(p: Participant) => p.setAllowance('0'), 'allowance_used_up'],
      [(p: Participant) => p.freeze(true), 'writing_paused'],
    ] as const) {
      const owner = await h.participant();
      await block(owner);
      const { storyId } = await begun(owner);
      const before = await snapshot(h);
      assert.deepEqual(
        await h.play.beginStory(owner, { storyId, setup: 1, revision: 1 }),
        { refused },
      );
      assert.deepEqual(await snapshot(h), before);
    }
  });

  it('SP-446 SP-381 with another prompt the setup waits for a decision, and can be kept', async () => {
    const owner = await h.participant();
    const prompt = 'A keeper who never sleeps.';
    const { storyId } = await begun(owner, { prompt });

    assert.equal(
      done(await h.play.readPrompts(owner, storyId)).current.prompt,
      prompt,
    );
    const open = await setupOf(owner, storyId);
    assert.equal(open.decisionOpen, true);
    assert.deepEqual(open.commands.keepSetup, { setup: 1, revision: 2 });
    done(await h.play.keepSetup(owner, { storyId, setup: 1, revision: 2 }));
    assert.equal((await setupOf(owner, storyId)).decisionOpen, false);
  });

  it('SP-449 SP-16 sent again it gives the same story and step, also after its starter changed or went', async () => {
    const owner = await h.participant();
    const { input, storyId, stepId } = await begun(owner);
    const before = await snapshot(h);
    const again = { storyId, stepId, replayed: true };

    shelf.set('lighthouse', { ...lighthouse, text: 'Another prompt.' });
    assert.deepEqual(await h.play.start(owner, input), again);
    shelf.delete('lighthouse');
    assert.deepEqual(await h.play.start(owner, input), again);
    assert.deepEqual(await snapshot(h), before);
    restock();
  });

  it.each([
    ['another starter', { starter: 'huge' }],
    ['no starter', { starter: undefined }],
  ])(
    'SP-16 the same key with %s is start_conflict and changes nothing',
    async (_name, changed) => {
      const owner = await h.participant();
      const { input } = await begun(owner);
      const { starter, ...rest } = { ...input, ...changed };
      await refusesAndKeepsNothing(
        owner,
        starter === undefined ? rest : { ...rest, starter },
        'start_conflict',
      );
    },
  );

  it('SP-16 SP-449 two identical starts at once make one story and one setup', async () => {
    const owner = await h.participant();
    restock();
    const input = fromStarter();
    const [first, second] = (
      await Promise.all([
        h.play.start(owner, input),
        h.play.start(owner, input),
      ])
    ).map(done);
    assert.ok(first && second);
    assert.equal(second.storyId, first.storyId);
    assert.equal(second.stepId, first.stepId);
    assert.deepEqual([first.replayed, second.replayed].sort(), [false, true]);
    assert.deepEqual(
      await h.rows(
        'select count(*)::int as setups from story_setup where story_id = $1',
        [first.storyId],
      ),
      [{ setups: 1 }],
    );
    assert.equal((await h.storiesOf(owner)).items.length, 1);
  });

  it('SP-450 documents at hand that the first passage cannot be given are refused, with the starter’s own prompt', async () => {
    const owner = await h.participant();
    restock();
    const input = fromStarter({ starter: 'huge' });
    await refusesAndKeepsNothing(owner, input, 'setup_too_large');

    const { storyId } = done(
      await h.play.start(owner, { ...input, prompt: 'Another.' }),
    );
    assert.deepEqual(
      await h.play.keepSetup(owner, { storyId, setup: 1, revision: 2 }),
      { refused: 'setup_too_large' },
    );
  });

  it('SP-444 SP-364 SP-368 SP-371 the story goes on as any other: another setup, then the first passage', async () => {
    const owner = await h.participant();
    const { storyId, stepId } = await begun(owner);
    assert.ok(stepId);

    done(await h.play.requestSetup(owner, { storyId, stepId, revision: 1 }));
    await h.runAttempt(
      h.started.at(-1) ?? '',
      h.storyteller(settingUp({ 'notes.md': 'The log.' }, ['notes.md'])),
    );
    assert.equal((await setupOf(owner, storyId)).current, 2);
    assert.deepEqual(await documentsOf(owner, storyId), [['notes.md', true]]);

    done(await h.play.beginStory(owner, { storyId, setup: 2, revision: 1 }));
    await h.runAttempt(h.started.at(-1) ?? '', h.storyteller(submitting({})));
    assert.equal(
      done(await h.play.readStory(owner, storyId)).passage?.number,
      1,
    );
  });

  it('SP-444 SP-449 a story keeps its copy of the setup, whatever becomes of another story or of the starter', async () => {
    const owner = await h.participant();
    const changing = await begun(owner);
    const { storyId } = await begun(owner);
    const copied = await documentsOf(owner, storyId);
    assert.ok(changing.stepId);
    assert.deepEqual(await documentsOf(owner, changing.storyId), copied);

    done(
      await h.play.requestSetup(owner, {
        storyId: changing.storyId,
        stepId: changing.stepId,
        revision: 1,
      }),
    );
    await h.runAttempt(
      h.started.at(-1) ?? '',
      h.storyteller(settingUp({ 'notes.md': 'The log.' }, ['notes.md'])),
    );
    shelf.set('lighthouse', {
      text: PROMPT,
      setup: {
        documents: [{ path: KEEPER.path, text: 'Nobody keeps the light.' }],
        atHand: [KEEPER.path],
      },
    });

    assert.deepEqual(await documentsOf(owner, storyId), copied);
    done(await h.play.beginStory(owner, { storyId, setup: 1, revision: 1 }));
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(h.started.at(-1) ?? '', storyteller);
    assert.ok(JSON.stringify(storyteller.requests[0]).includes(KEEPER.text));
    restock();
  });

  it('SP-371 the first passage is given the documents at hand of the starter', async () => {
    const owner = await h.participant();
    const { storyId } = await begun(owner);
    done(await h.play.beginStory(owner, { storyId, setup: 1, revision: 1 }));
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(h.started.at(-1) ?? '', storyteller);
    const sent = JSON.stringify(storyteller.requests[0]);
    assert.ok(sent.includes(KEEPER.text));
    assert.ok(!sent.includes(TIDES.text));
  });

  it('SP-448 the inspection says that the step was prepared and shows what it published', async () => {
    const owner = await h.participant();
    const { storyId, stepId } = await begun(owner, { inspect: true });
    const inspection = h.inspection(owner);
    assert.ok(inspection);
    const [step] = done(await inspection.listSteps(owner, storyId));
    assert.equal(step?.stepId, stepId);
    assert.deepEqual(step.attempts, []);
    assert.deepEqual(step.prepared?.published, [
      { path: KEEPER.path, version: 1 },
      { path: TIDES.path, version: 1 },
    ]);
  });
});

describe('an erased story begun from a starter', () => {
  it('SP-448 SP-479 is inspected without an error and shows nothing published', async () => {
    const owner = await h.participant();
    const { storyId } = await begun(owner, { inspect: true });
    const inspection = h.inspection(owner);
    assert.ok(inspection !== null);

    await h.play.eraseStory(storyId);

    const steps = done(await inspection.listSteps(owner, storyId));

    assert.deepEqual(
      steps.map((step) => step.prepared),
      [{ published: [] }],
    );
    const reads = JSON.stringify(steps);
    assert.ok(!reads.includes(KEEPER.path) && !reads.includes(TIDES.path));
  });
});
