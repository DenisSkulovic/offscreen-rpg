// Specification of what one turn remembers between its steps (AGT-12, AGT-21, AGT-44).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  LIMITS,
  SUBMIT_TOOLS,
  createDefinition,
} from '../../test/fixtures/turn.js';
import { CONTEXT_CAPS } from '../context/model-context.rules.js';
import type { Terminal } from '../definition/definition.types.js';
import { TurnState } from './turn.state.js';

const state = (terminal: Terminal) =>
  new TurnState({
    turnId: 'turn-7',
    definition: createDefinition({ tools: SUBMIT_TOOLS, terminal }),
    limits: { ...LIMITS, submissionAttempts: 1 },
    caps: CONTEXT_CAPS,
    instructions: 'Rules.',
    messages: [{ role: 'user', content: 'Ask.' }],
  });

test('AGT-21 a turn starts from the admitted context with nothing reminded or proposed', () => {
  const turn = state('text');
  assert.deepEqual(turn.messages, [{ role: 'user', content: 'Ask.' }]);
  assert.equal(turn.reminded, 0);
  assert.equal(turn.seenCallIds.size, 0);
  assert.equal(turn.effects.key(0), 'turn-7:e0');
});

test('AGT-29 AGT-93 only a tool terminal has a submission tool and a reserve for it', () => {
  const tool = state({ tool: 'submit' });
  assert.equal(tool.submission, 'submit');
  assert.equal(tool.budget.attemptsLeft(false), 3);
  const text = state('text');
  assert.equal(text.submission, undefined);
  assert.equal(text.budget.attemptsLeft(false), 4);
});

test('AGT-17 AGT-20 the effects of a turn follow its tools and limits', () => {
  const turn = state('text');
  turn.effects.settle({ kind: 'ok', output: 'x' }, 'submit', 0);
  assert.deepEqual(turn.effects.record().effects.applied, ['turn-7:e0']);
  const over = turn.effects.settle(
    { kind: 'ok', output: 'x'.repeat(4095) },
    'read_doc',
    1,
  );
  assert.equal(
    Reflect.get(Object(Reflect.get(Object(over), 'output')), 'code'),
    'result-too-large',
  );
});
