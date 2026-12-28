// Specification of turn admission (AGT-1 to AGT-4, AGT-83 to AGT-85, AGT-199): what may start a turn
// and what it starts with.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  LIMITS,
  SUBMIT_TOOLS,
  createAdmitted,
  createDefinition,
  malformedAdmissions,
  unusableAdmissions,
  type DefinitionOptions,
} from '../../test/fixtures/turn.js';
import { admit } from './admission.rules.js';
import type { Admission } from './admission.types.js';

/** `admit` given values its types refuse. */
const admitRaw = (definition: unknown, admitted: unknown): unknown =>
  Reflect.apply(admit, undefined, [definition, admitted]);

function admitted(
  limits: Readonly<Record<string, unknown>> = {},
  definition: DefinitionOptions = {},
): Admission {
  const result = admit(createDefinition(definition), createAdmitted(limits));
  assert.ok(typeof result !== 'string', JSON.stringify(result));
  return result;
}
const SUBMITTING: DefinitionOptions = {
  tools: SUBMIT_TOOLS,
  terminal: { tool: 'submit' },
};
const submitting = (limits: Readonly<Record<string, unknown>>) =>
  admit(createDefinition(SUBMITTING), createAdmitted(limits));

test('AGT-1 AGT-21 an admission holds the definition, the task id, its limits, the caps and the first context', () => {
  const result = admitted();
  assert.equal(result.turnId, 'turn-1');
  assert.equal(result.instructions, 'You are a bounded research agent.');
  assert.deepEqual(result.messages, [
    { role: 'user', content: 'What do A and B say?' },
  ]);
  assert.deepEqual(result.limits, LIMITS);
  assert.ok(Object.isFrozen(result.limits));
  assert.equal(result.definition.terminal, 'text');
  assert.equal(result.caps.stepBytes, 2 * 1024 * 1024);
  assert.equal(admitted({}, { caps: { stepBytes: 900 } }).caps.stepBytes, 900);
});

test('AGT-2 AGT-83 a malformed admission or instructions that are no text are refused', () => {
  for (const scenario of malformedAdmissions()) {
    assert.equal(
      admitRaw(scenario.definition, scenario.admitted),
      'invalid-admission',
      scenario.label,
    );
  }
});

test('AGT-83 a user input that is not text is refused', () => {
  for (const userInput of [7, null]) {
    assert.equal(
      admitRaw(createDefinition(), { ...createAdmitted(), userInput }),
      'invalid-admission',
    );
  }
  assert.equal(
    admitRaw(createDefinition(), { ...createAdmitted(), userInput: '\ud800' }),
    'invalid-admission',
  );
});

test('AGT-2 each limit must be given, and is refused below its least value, never clamped', () => {
  const zeroAllowed = ['deadlineAt', 'maxToolAttempts', 'finalTimeReserveMs'];
  for (const key of Object.keys(LIMITS)) {
    const without: Record<string, unknown> = { ...LIMITS };
    Reflect.deleteProperty(without, key);
    assert.equal(
      admitRaw(createDefinition(), { ...createAdmitted(), limits: without }),
      'invalid-admission',
      `missing ${key}`,
    );
    for (const value of [-1, 0.5]) {
      assert.equal(
        admit(createDefinition(), createAdmitted({ [key]: value })),
        'invalid-admission',
        `${key}=${String(value)}`,
      );
    }
    const zero = admit(createDefinition(), createAdmitted({ [key]: 0 }));
    assert.equal(zero !== 'invalid-admission', zeroAllowed.includes(key), key);
  }
});

test('AGT-84 a definition recorded with limits is admitted, and those limits are ignored', () => {
  const recorded = {
    ...createDefinition(),
    limits: { maxSteps: 1, maxToolCalls: 0 },
  };
  const result = admit(recorded, createAdmitted());
  assert.ok(typeof result !== 'string', JSON.stringify(result));
  assert.deepEqual(result.limits, LIMITS);
  assert.deepEqual(Object.keys(result.definition), ['tools', 'terminal']);
});

test('AGT-85 limits that leave no usable turn are refused', () => {
  for (const scenario of unusableAdmissions()) {
    assert.equal(
      admit(scenario.definition, scenario.admitted),
      'invalid-admission',
      scenario.label,
    );
  }
});

test('AGT-85 the output allowance must be larger than the final reserve by at least one token', () => {
  assert.equal(admitted({ finalOutputTokens: 1023 }).turnId, 'turn-1');
  assert.equal(
    admit(createDefinition(), createAdmitted({ finalOutputTokens: 1024 })),
    'invalid-admission',
  );
});

test('AGT-199 a task takes 10,000 steps and tool attempts, and no more of either', () => {
  for (const key of ['maxSteps', 'maxToolAttempts'] as const) {
    assert.equal(admitted({ [key]: 10_000 }).limits[key], 10_000, key);
    assert.equal(
      admit(createDefinition(), createAdmitted({ [key]: 10_001 })),
      'invalid-admission',
      key,
    );
  }
});

test('AGT-2 AGT-81 AGT-85 a tool terminal takes 1 to 3 submission attempts with one ordinary step and attempt more', () => {
  for (const submissionAttempts of [1, 3]) {
    const exact = {
      submissionAttempts,
      maxSteps: submissionAttempts + 1,
      maxToolAttempts: submissionAttempts + 1,
    };
    assert.notEqual(submitting(exact), 'invalid-admission');
  }
  assert.notEqual(
    submitting({ submissionAttempts: 1, textReminders: 0 }),
    'invalid-admission',
  );
  for (const textReminders of [-1, 1.5]) {
    assert.equal(
      submitting({ submissionAttempts: 1, textReminders }),
      'invalid-admission',
    );
  }
  assert.equal(
    admit(createDefinition(), createAdmitted({ textReminders: 1 })),
    'invalid-admission',
  );
});

test('AGT-4 AGT-84 an initial context over a cap is a context limit', () => {
  for (const caps of [{ inputBytes: 10 }, { instructionsBytes: 10 }]) {
    assert.equal(
      admit(createDefinition({ caps }), createAdmitted()),
      'context-limit',
    );
  }
  assert.equal(
    admitRaw(createDefinition({ caps: { stepBytes: -1 } }), createAdmitted()),
    'invalid-admission',
  );
});
