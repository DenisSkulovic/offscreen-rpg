// Specification of turn admission (AGT-1 to AGT-4, AGT-42, AGT-75, AGT-83 to AGT-85): what may start a turn
// and what it starts with.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  LIMITS,
  SUBMIT_TOOLS,
  createAdmitted,
  createDefinition,
  descriptor,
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

test('AGT-2 AGT-83 AGT-84 a malformed admission or definition is refused', () => {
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

test('AGT-85 lowered limits that leave no usable turn are refused', () => {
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

test('AGT-3 definition ceilings lower the admitted step and attempt limits and never raise them', () => {
  const lowered = admitted({}, { limits: { maxSteps: 2, maxToolCalls: 1 } });
  assert.equal(lowered.limits.maxSteps, 2);
  assert.equal(lowered.limits.maxToolAttempts, 1);
  const higher = admitted(
    { maxSteps: 2, maxToolAttempts: 3 },
    { limits: { maxSteps: 100, maxToolCalls: 100 } },
  );
  assert.equal(higher.limits.maxSteps, 2);
  assert.equal(higher.limits.maxToolAttempts, 3);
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

test('AGT-42 AGT-75 AGT-84 a turn admits only a carried definition of the documented shape within the definition caps', () => {
  const carried = () =>
    createDefinition({ tools: SUBMIT_TOOLS, terminal: 'text' });
  const run = (definition: unknown) => admitRaw(definition, createAdmitted());
  assert.notEqual(run(carried()), 'invalid-admission');
  const withTool = (patch: Readonly<Record<string, unknown>>) => {
    const value = carried();
    return {
      ...value,
      tools: [{ ...value.tools[0], ...patch }, ...value.tools.slice(1)],
    };
  };
  const withoutDigest: Record<string, unknown> = {
    ...descriptor('read_doc'),
  };
  delete withoutDigest.digest;
  const many = Array.from({ length: 129 }, (_, i) =>
    descriptor(`tool_${String(i)}`),
  );
  const invalid: unknown[] = [
    { ...carried(), extra: 1 },
    { tools: [], terminal: 'text' },
    { ...carried(), tools: 'x' },
    withTool({ attachment: 'base' }),
    { ...carried(), tools: [withoutDigest] },
    withTool({ name: 'Bad-Name' }),
    withTool({ name: 'a'.repeat(65) }),
    withTool({ name: 'constructor' }),
    withTool({ name: 'prototype' }),
    withTool({ version: ' 1' }),
    withTool({ digest: 'F'.repeat(64) }),
    withTool({ digest: 'f'.repeat(63) }),
    withTool({ kind: 'admin' }),
    withTool({ bytes: 64 * 1024 + 1 }), // over the descriptor-bytes cap (policy)
    { ...carried(), terminal: 'stream' },
    { ...carried(), terminal: { tool: 'constructor' } },
    { ...carried(), terminal: { tool: 'read_doc' } }, // a read tool
    { ...carried(), tools: [...carried().tools, descriptor('read_doc')] },
    { ...carried(), tools: many }, // over the tool-count cap (policy)
    { ...carried(), limits: { maxSteps: 4 } },
    { ...carried(), limits: { maxSteps: 4, maxToolCalls: 4, extra: 1 } },
    { ...carried(), limits: { maxSteps: -1, maxToolCalls: 1 } },
    { ...carried(), limits: { maxSteps: 1.5, maxToolCalls: 1 } },
    { ...carried(), limits: { maxSteps: 10_001, maxToolCalls: 1 } }, // over the ceiling cap (policy)
  ];
  for (const value of invalid) {
    assert.equal(
      run(value),
      'invalid-admission',
      JSON.stringify(value).slice(0, 200),
    );
  }
});
