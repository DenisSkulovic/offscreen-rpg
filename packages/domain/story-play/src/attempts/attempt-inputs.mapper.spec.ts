// Specification: what a model call was sent with, copied from its record (SP-487), and what stands
// for a label of it that no list knows (SP-485).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { PROFILE } from '../../test/fixtures/ended-attempt.js';
import { routes } from '../../test/fixtures/illustration-config.js';
import { toSentAttributes } from './attempt-inputs.mapper.js';
import { listBookedNames } from './attempt-trace.rules.js';

const names = listBookedNames(routes);

const digest = (letter: string) => letter.repeat(64);

/** What a call's record keeps of what it was sent with. */
const recorded = (over: Record<string, unknown> = {}) => ({
  instructions: {
    fixed: digest('a'),
    turn: digest('b'),
    storytellerPrompt: digest('c'),
    profile: PROFILE,
  },
  model: 'scripted/model',
  tools: [
    { name: 'submit', digest: digest('d') },
    { name: 'read_file', digest: digest('e') },
  ],
  output: digest('f'),
  settings: {
    max_tokens: 1000,
    tool_choice: 'auto',
    provider: {
      only: ['scripted'],
      allow_fallbacks: false,
      require_parameters: true,
      data_collection: 'deny',
      zdr: true,
      max_price: { prompt: 0.15, completion: 0.6, request: 0 },
    },
    usage: { include: true },
    reasoning: { effort: 'none' },
    stream: true,
    stream_options: { include_usage: true },
  },
  ...over,
});

/** The attributes that the record gives, without those that are absent. */
const sentWith = (inputs?: unknown) =>
  Object.fromEntries(
    Object.entries(toSentAttributes(inputs, names)).filter(
      ([, value]) => value !== undefined,
    ),
  );

it('SP-487 a model call carries the identities and settings that its record holds', () => {
  assert.deepEqual(sentWith(recorded()), {
    'llm.prompt_template.version': digest('a'),
    'offscreen.input.turn': digest('b'),
    'offscreen.input.storyteller_prompt': digest('c'),
    'offscreen.input.profile': PROFILE,
    'offscreen.input.model': 'scripted/model',
    'offscreen.input.tool.submit': digest('d'),
    'offscreen.input.tool.read_file': digest('e'),
    'offscreen.input.output': digest('f'),
    'offscreen.input.setting.max_tokens': 1000,
    'offscreen.input.setting.max_price_prompt_microusd': 150000,
    'offscreen.input.setting.max_price_completion_microusd': 600000,
    'offscreen.input.setting.max_price_request_microusd': 0,
    'offscreen.input.setting.tool_choice': 'auto',
    'offscreen.input.setting.host': 'scripted',
    'offscreen.input.setting.data_collection': 'deny',
    'offscreen.input.setting.reasoning': 'none',
    'offscreen.input.setting.allow_fallbacks': 'false',
    'offscreen.input.setting.require_parameters': 'true',
    'offscreen.input.setting.zero_retention': 'true',
    'offscreen.input.setting.usage_included': 'true',
    'offscreen.input.setting.stream': 'true',
    'offscreen.input.setting.stream_usage': 'true',
  });
});

it('SP-487 a call whose record holds nothing, or not that, says nothing of it', () => {
  assert.deepEqual(sentWith(), {});
  const bare = {
    instructions: { fixed: 'Write plainly.', other: digest('a') },
    model: 'scripted/model',
    tools: [],
    settings: { max_tokens: 'many', stream: 'yes', provider: 'any' },
  };
  assert.deepEqual(sentWith(bare), {
    'offscreen.input.model': 'scripted/model',
  });
});

it('SP-485 SP-487 a model, host, tool or label of a record that no list knows is the stand-in', () => {
  const strange = recorded({
    model: 'new/model',
    tools: [{ name: 'made_up', digest: digest('d') }],
    settings: {
      tool_choice: { type: 'tool', toolName: 'submit' },
      provider: { only: ['a', 'b'], data_collection: 'perhaps' },
      reasoning: { effort: 'high' },
    },
  });
  const said = sentWith(strange);
  assert.deepEqual(
    [
      said['offscreen.input.model'],
      said['offscreen.input.tool.unknown'],
      said['offscreen.input.setting.tool_choice'],
      said['offscreen.input.setting.host'],
      said['offscreen.input.setting.data_collection'],
      said['offscreen.input.setting.reasoning'],
    ],
    ['other', digest('d'), 'other', 'other', 'other', 'other'],
  );
});

it.each([
  ['instructions', { instructions: 'none' }, 'llm.prompt_template.version'],
  ['tools', { tools: 'none' }, 'offscreen.input.tool.submit'],
  [
    'a tool',
    { tools: [{ digest: digest('d') }] },
    'offscreen.input.tool.submit',
  ],
  ['settings', { settings: 'none' }, 'offscreen.input.setting.stream'],
])(
  'SP-487 %s not of its form is left out, and the rest stays',
  (_, over, gone) => {
    const said = sentWith(recorded(over));
    assert.equal(said[gone], undefined);
    assert.equal(said['offscreen.input.model'], 'scripted/model');
    assert.equal(said['offscreen.input.output'], digest('f'));
  },
);

it('SP-487 a tool not of its form takes no other tool with it', () => {
  const tools = [{ name: 7 }, { name: 'submit', digest: digest('d') }];
  assert.equal(
    sentWith(recorded({ tools }))['offscreen.input.tool.submit'],
    digest('d'),
  );
});
