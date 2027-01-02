// Specification: the trace of an ended attempt, over its stored records: one tree for each end,
// with a child for each call (SP-481), and no text of the story in what is sent (SP-483). Its
// times, labels and counts are proved in attempt-trace.mapper and attempt-trace.rules.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it, vi } from 'vitest';
import { createPlannedSpans } from '@offscreen/observability/planned-span';
import { createAttemptVocabulary } from '../../src/attempts/attempt-trace.rules.js';
import { ToolCallService } from '../../src/writing/turn/tool-calls/tool-call.service.js';
import {
  call,
  MODEL_FAILURE,
  provision,
  settingUp,
  submitting,
  tools,
  type Harness,
} from '../fixtures/harness.js';
import { startWithOpening } from '../fixtures/start-opening.js';
import { isRefusal } from '../fixtures/target.js';
import { exportedBytes } from '../fixtures/trace-receiver.js';

describe('the trace of an ended attempt', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision();
  });
  afterAll(async () => {
    await h.cleanup();
  });

  /** A story whose opening is admitted and not yet run. */
  async function admitted() {
    const owner = await h.participant();
    const started = await startWithOpening(h, owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      prompt: 'A harbor town where the bells ring backwards.',
    });
    assert.ok(!isRefusal(started));
    const attemptId = h.started.at(-1);
    assert.ok(attemptId !== undefined, 'no attempt was started');
    return { owner, storyId: started.storyId, attemptId };
  }

  /** The only record of the attempt, with how it ended and what its model calls came to. */
  function treeOf(attemptId: string) {
    const [record, ...rest] = h.attemptRecords.filter(
      ({ attributes }) =>
        attributes['offscreen.story.attempt.id'] === attemptId,
    );
    assert.ok(record !== undefined, 'no record of the attempt');
    assert.deepEqual(rest, [], 'the attempt is recorded once');
    const { attributes } = record;
    const calls = (record.children ?? []).filter(
      ({ name }) => name === 'model call',
    );
    return {
      attributes,
      calls,
      end: [
        attributes['offscreen.story.attempt.outcome'],
        attributes['offscreen.story.attempt.reason'],
      ],
      states: calls.map(
        (call) => call.attributes['offscreen.model_call.state'],
      ),
      tools: (record.children ?? [])
        .filter(({ name }) => name === 'tool call')
        .map(({ attributes: of }) => [
          of['tool.name'],
          of['offscreen.tool.code'] ?? of['offscreen.tool.outcome'],
        ]),
    };
  }

  it('SP-481 SP-486 a published attempt is one tree of its model calls, its tool calls and the calls refused, also when its end is repeated', async () => {
    const { storyId, attemptId } = await admitted();
    await h.runAttempt(
      attemptId,
      h.storyteller([
        tools(call('read_file', { path: 'absent.md' }), call('submit', {})),
        ...submitting({}),
      ]),
    );
    const tree = treeOf(attemptId);
    const { attributes, calls, end, states } = tree;
    assert.deepEqual(end, ['published', undefined]);
    assert.deepEqual(states, ['accepted', 'accepted', 'accepted']);
    assert.deepEqual(tree.tools, [
      ['read_file', 'file-not-found'],
      ['write_file', 'ok'],
      ['submit', 'ok'],
      ['submit', 'submission-not-run'],
    ]);
    assert.equal(attributes['session.id'], storyId);
    assert.equal(attributes['offscreen.story.turn.code'], 'ok');
    assert.equal(attributes['offscreen.story.model_calls'], 3);
    assert.equal(attributes['offscreen.story.tool_calls'], 3);
    assert.equal(attributes['offscreen.story.refused_calls'], 1);
    assert.equal(attributes['offscreen.story.never_run_calls'], 0);
    const [model] = calls;
    assert.equal(model?.attributes['llm.model_name'], 'e2e/scripted');
    assert.equal(model.attributes['llm.provider'], 'scripted');
    assert.ok(Number(model.attributes['llm.token_count.prompt']) > 0);
    assert.ok(Number(model.attributes['offscreen.usage.cost_microusd']) > 0);

    await h.internals.workerServices().writePassage.finish({
      attemptId,
      executionRef: `execution-${attemptId}`,
      mode: 'scripted',
      span: createPlannedSpans().plan(attemptId),
      finished: {
        kind: 'sealed',
        turnCode: 'ok',
        tally: { toolCalls: 4, refusedCalls: 2 },
        refused: [],
        unrun: [],
      },
    });
    treeOf(attemptId);
  });

  it('SP-487 two calls that differ in one tool description differ in that tool’s attribute alone', async () => {
    /** The first call of an attempt, with what its record says it was sent with. */
    async function firstCall() {
      const { attemptId } = await admitted();
      await h.runAttempt(attemptId, h.storyteller(submitting({})));
      const sent = Object.fromEntries(
        Object.entries(treeOf(attemptId).calls[0]?.attributes ?? {}).filter(
          ([name, value]) =>
            value !== undefined &&
            (name.startsWith('offscreen.input.') ||
              name === 'llm.prompt_template.version'),
        ),
      );
      const [stored] = await h.rows<{
        inputs: { tools: { name: string; digest: string }[] };
      }>(
        'select inputs from model_call where ordinal = 1 and operation_id = (select operation_id from story_attempt where id = $1)',
        [attemptId],
      );
      const submit = stored?.inputs.tools.find(({ name }) => name === 'submit');
      assert.equal(sent['offscreen.input.tool.submit'], submit?.digest);
      return sent;
    }

    const was = await firstCall();
    const spy = vi.spyOn(ToolCallService.prototype, 'bind');
    /** As `bind` does, and then the description of one tool is another. */
    async function altered(
      this: ToolCallService,
      context: Parameters<ToolCallService['bind']>[0],
    ) {
      // With nothing armed, this call is the real `bind`.
      const bindings = await this.bind(context);
      for (const { name, definition } of bindings) {
        if (name === 'submit') {
          Object.assign(definition, {
            description: 'Hand in the passage, now.',
          });
        }
      }
      spy.mockImplementationOnce(altered);
      return bindings;
    }
    spy.mockImplementationOnce(altered);
    const is = await firstCall();
    spy.mockRestore();

    assert.deepEqual(Object.keys(is), Object.keys(was));
    assert.deepEqual(
      Object.keys(was).filter((name) => was[name] !== is[name]),
      ['offscreen.input.tool.submit'],
    );
  });

  it('SP-481 an attempt whose model call failed is a tree with its reason and that call', async () => {
    const { attemptId } = await admitted();
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const { end, calls } = treeOf(attemptId);
    assert.deepEqual(end, ['failed', 'model_failure']);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.failed, true);
  });

  it('SP-481 a call that Usage refused to reserve is a child without a model, a supplier or a cost', async () => {
    const { owner, attemptId } = await admitted();
    await h.runAttempt(attemptId, h.storyteller(submitting({})), {
      at: 'before_authorize',
      call: 1,
      run: () => owner.freeze(true),
    });
    const { end, calls } = treeOf(attemptId);
    assert.deepEqual(end, ['failed', 'paused']);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.failed, true);
    for (const missing of [
      'llm.model_name',
      'llm.provider',
      'offscreen.usage.cost_microusd',
    ]) {
      assert.equal(calls[0].attributes[missing], undefined, missing);
    }
  });

  it('SP-481 SP-482 an attempt that recovery ended is one tree, and the call it settled has no length', async () => {
    const { attemptId } = await admitted();
    await h.runAttempt(attemptId, h.storyteller(submitting({})), {
      at: 'after_send',
      call: 2,
    });
    assert.equal(
      h.attemptRecords.some(
        ({ attributes }) =>
          attributes['offscreen.story.attempt.id'] === attemptId,
      ),
      false,
      'nothing is recorded before the end',
    );
    await h.recover({ executionEnded: true });
    const tree = treeOf(attemptId);
    const { calls, end, states } = tree;
    assert.equal(end[0], 'failed');
    assert.deepEqual(tree.tools, [['write_file', 'ok']]);
    assert.deepEqual(states, ['accepted', 'settled']);
    const [, lost] = calls;
    assert.equal(lost?.failed, true);
    assert.equal(lost.endedAtMs, lost.startedAtMs);
  });

  it('SP-481 an attempt that never began, whether its time ran out or its story was erased, is a tree without children', async () => {
    const late = await admitted();
    h.clock.advance(24 * 60 * 60 * 1000);
    await h.recover({ executionEnded: true });
    assert.deepEqual(treeOf(late.attemptId).end, ['failed', 'deadline']);
    assert.deepEqual(treeOf(late.attemptId).calls, []);

    const erased = await admitted();
    await h.play.eraseStory(erased.storyId);
    assert.deepEqual(treeOf(erased.attemptId).end, ['failed', 'cancelled']);
    assert.deepEqual(treeOf(erased.attemptId).calls, []);
  });

  it('SP-483 what the tracer sends of an attempt holds no word of the story, its documents or the Storyteller’s work', async () => {
    const words = {
      title: 'titlesentinel',
      prompt: 'promptsentinel',
      instructions: 'instructionsentinel',
      path: 'pathsentinel',
      document: 'documentsentinel',
      input: 'inputsentinel',
      refusal: 'refusalsentinel',
      passage: 'passagesentinel',
      option: 'optionsentinel',
    };
    const owner = await h.participant();
    const { id, revision } = await h.profile(owner);
    const started = await h.play.start(owner, {
      profile: { id, revision },
      clientKey: randomUUID(),
      mode: 'scripted',
      prompt: `A town. ${words.prompt}`,
      storytellerPrompt: `Write plainly. ${words.instructions}`,
    });
    assert.ok(!isRefusal(started));
    const { storyId } = started;
    const run = async (script: Parameters<Harness['storyteller']>[0]) => {
      const attemptId = h.started.at(-1);
      assert.ok(attemptId !== undefined);
      const storyteller = h.storyteller(script);
      const end = await h.runAttempt(attemptId, storyteller);
      assert.equal(end.state, 'published');
      return { attemptId, requests: storyteller.requests };
    };
    const path = `world/${words.path}.md`;
    const setup = await run(settingUp({ [path]: `It is ${words.document}.` }));
    const begun = await h.play.beginStory(owner, {
      storyId,
      setup: 1,
      revision: 1,
    });
    assert.ok(!isRefusal(begun));
    const opening = await run([
      // A document and a file come back as results, the name of an absent file in a refusal.
      tools(
        call('library_read', { path }),
        call('write_file', { path: 'notes.md', content: words.input }),
        call('read_file', { path: 'notes.md' }),
      ),
      tools(
        call('submit', {
          passage: { file: `${words.refusal}.md` },
          options: [{ label: 'Wait' }, { label: 'Go' }],
          publish: [],
          remove: [],
          atHand: [],
        }),
      ),
      ...submitting({
        title: words.title,
        text: `The bells. ${words.passage}`,
        options: [{ label: words.option }, { label: 'Go' }],
      }),
    ]);

    // Each word was there to be found: in what the model was told, or in what was published.
    const published = await h.play.readPassage(owner, storyId, 1);
    const seen = JSON.stringify([setup.requests, opening.requests, published]);
    for (const word of Object.values(words)) {
      assert.ok(seen.includes(word), word);
    }

    const records = h.attemptRecords.filter(
      ({ attributes }) => attributes['session.id'] === storyId,
    );
    assert.equal(records.length, 2);
    // SP-487: all that the record of a call holds, under the names the model was given.
    const sent = records
      .find(
        ({ attributes }) =>
          attributes['offscreen.story.attempt.id'] === opening.attemptId,
      )
      ?.children?.find(({ name }) => name === 'model call');
    assert.deepEqual(
      Object.entries(sent?.attributes ?? {})
        .filter(
          ([name, value]) =>
            value !== undefined &&
            (name.startsWith('offscreen.input.') ||
              name === 'llm.prompt_template.version'),
        )
        .map(([name]) => name)
        .toSorted(),
      [
        'llm.prompt_template.version',
        'offscreen.input.turn',
        'offscreen.input.storyteller_prompt',
        'offscreen.input.profile',
        'offscreen.input.model',
        ...(opening.requests[0]?.tools ?? []).map(
          (tool) => `offscreen.input.tool.${tool}`,
        ),
        ...[
          'max_tokens',
          'tool_choice',
          'host',
          'data_collection',
          'max_price_prompt_microusd',
          'max_price_completion_microusd',
          'max_price_request_microusd',
          'allow_fallbacks',
          'require_parameters',
          'zero_retention',
          'usage_included',
          'stream',
          'stream_usage',
        ].map((setting) => `offscreen.input.setting.${setting}`),
      ].toSorted(),
    );
    const vocabulary = createAttemptVocabulary(h.internals.config.routes);
    const { bytes, diagnostics } = await exportedBytes(vocabulary, records);
    assert.deepEqual(diagnostics, []);
    for (const sent of [
      setup.attemptId,
      opening.attemptId,
      'e2e/scripted',
      'library_read',
      'offscreen.input.tool.library_read',
      'offscreen.input.setting.stream',
    ]) {
      assert.ok(bytes.includes(sent), sent);
    }
    for (const word of [...Object.values(words), owner.userId]) {
      assert.ok(!bytes.includes(word), word);
    }
  });
});
