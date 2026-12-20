// Specification: what the story answers to the image job: who may go on, the prompt from the
// published passage, what a delivered or failed job means for the passage, and the notice to
// readers (SP-214, SP-216, SP-218).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { Tx } from '@offscreen/db';
import { storyIllustration } from '../../../src/db/tables/illustrations.js';
import { illustrationHooks } from '../../../src/illustrations/hooks.js';
import {
  ILLUSTRATION,
  NOW,
  STORY,
  passageOf,
  rowOf,
  serverOf,
  writes,
  type Extra,
  type Tables,
} from './illustration-fixtures.js';

const record = () => ({
  story_illustration: [
    rowOf(storyIllustration, {
      id: ILLUSTRATION,
      story_id: STORY,
      passage_number: 1,
      actor_id: 'user-1',
    }),
  ],
});

async function hooksOver(
  text: string,
  options: {
    erased?: boolean;
    noRecord?: boolean;
    erasedText?: boolean;
    change?: (tables: Tables) => Tables;
    notify?: (storyId: string) => void;
  } = {},
) {
  const { tables, extra } = await passageOf(text, {
    erased: options.erasedText,
  });
  const all = (options.change ?? ((t) => t))({
    ...tables,
    ...(options.noRecord ? { story_illustration: [] } : record()),
  });
  const answer: Extra = (s) =>
    options.erased && s.text.includes('from text_scope')
      ? [{ erased: true }]
      : extra(s);
  const { db, statements } = serverOf(all, answer);
  const hooks = illustrationHooks({
    db,
    clock: () => NOW,
    ...(options.notify && { notify: options.notify }),
  });
  const inTx = <T>(work: (tx: Tx) => Promise<T>) => db.transaction(work);
  return { hooks, inTx, statements };
}

it('SP-214: the requester, the story and the passage decide whether the job may go on: continue, stop or gone', async () => {
  const ok = await hooksOver('text');
  assert.equal(
    await ok.inTx((tx) => ok.hooks.admit(tx, ILLUSTRATION)),
    'continue',
  );
  const cases: [string, Parameters<typeof hooksOver>[1], string][] = [
    ['record gone', { noRecord: true }, 'gone'],
    ['story erased', { erased: true }, 'gone'],
    ['play lost', { change: (t) => ({ ...t, story_member: [] }) }, 'stop'],
    [
      'passage missing',
      { change: (t) => ({ ...t, story_passage: [] }) },
      'stop',
    ],
  ];
  for (const [, options, expected] of cases) {
    const h = await hooksOver('text', options);
    assert.equal(
      await h.inTx((tx) => h.hooks.admit(tx, ILLUSTRATION)),
      expected,
    );
  }
});

it('SP-216: the prompt is the published passage text behind a fixed prefix', async () => {
  const h = await hooksOver('The fox crossed the river.');
  assert.equal(
    await h.inTx((tx) => h.hooks.prompt(tx, ILLUSTRATION)),
    'Illustration of this story passage: The fox crossed the river.',
  );
});

it('SP-216: control characters other than a line feed are replaced by spaces', async () => {
  const h = await hooksOver('one\u0007two\nthree\u007Ffour');
  assert.equal(
    await h.inTx((tx) => h.hooks.prompt(tx, ILLUSTRATION)),
    'Illustration of this story passage: one two\nthree four',
  );
});

it('SP-216: a long passage is cut to the prompt bound at a character boundary', async () => {
  const h = await hooksOver('é'.repeat(3000));
  const prompt = await h.inTx((tx) => h.hooks.prompt(tx, ILLUSTRATION));
  assert.ok(prompt !== undefined);
  assert.ok(Buffer.byteLength(prompt, 'utf8') <= 2000);
  assert.ok(!prompt.includes('\uFFFD'));
  assert.ok(prompt.startsWith('Illustration of this story passage: éé'));
});

it('SP-216: a passage whose text is erased, blank or missing, or a record that is gone, gives no prompt', async () => {
  for (const [text, options] of [
    ['gone', { erasedText: true }],
    ['   \n ', {}],
    ['text', { change: (t: Tables) => ({ ...t, story_passage: [] }) }],
    ['text', { noRecord: true }],
  ] as const) {
    const h = await hooksOver(text, options);
    assert.equal(
      await h.inTx((tx) => h.hooks.prompt(tx, ILLUSTRATION)),
      undefined,
    );
  }
});

it('SP-214: the lock is the story lock; a record that is gone has none to take', async () => {
  const present = await hooksOver('text');
  await present.inTx((tx) => present.hooks.lock(tx, ILLUSTRATION));
  const absent = await hooksOver('text', { noRecord: true });
  await absent.inTx((tx) => absent.hooks.lock(tx, ILLUSTRATION));
  assert.ok(present.statements.length > absent.statements.length);
});

it('SP-216: a delivered job makes the illustration shown and a failed one failed with the job reason, only while pending', async () => {
  for (const [outcome, state, failure] of [
    [{ kind: 'delivered' }, 'shown', null],
    [{ kind: 'failed', reason: 'deadline' }, 'failed', 'deadline'],
  ] as const) {
    const h = await hooksOver('text');
    await h.inTx((tx) => h.hooks.finish(tx, ILLUSTRATION, outcome));
    const [update] = writes(h.statements, 'update', 'story_illustration');
    assert.ok(update);
    assert.deepEqual(update.values.slice(0, 2), [state, failure]);
    assert.ok(update.values.includes('pending'));
  }
});

it('SP-216: the readers of the story are told, and a record that is gone tells nobody', async () => {
  const told: string[] = [];
  const h = await hooksOver('text', { notify: (id) => void told.push(id) });
  await h.hooks.notify(ILLUSTRATION);
  assert.deepEqual(told, [STORY]);
  const none = await hooksOver('text', {
    noRecord: true,
    notify: (id) => void told.push(id),
  });
  await none.hooks.notify(ILLUSTRATION);
  assert.deepEqual(told, [STORY]);
});
