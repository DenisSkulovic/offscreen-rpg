// Specification: what admitting a step asks of Usage (SP-31, SP-32) and what each Usage refusal means
// to a participant (SP-36).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { FakeUsage } from '@offscreen/usage/testing';
import {
  admissionRefusal,
  inspectionRefusal,
  modeRefusal,
  toUsageAllocation,
} from '../../../src/admitting-an-attempt/attempt-admission.rules.js';
import { AttemptAdmissionService } from '../../../src/admitting-an-attempt/attempt-admission.service.js';
import { AttemptRepository } from '../../../src/admitting-an-attempt/attempt.repository.js';
import { SpendingService } from '../../../src/spending/spending.service.js';
import { Refused } from '../../../src/story-play.errors.js';
import { configOver, routes } from './illustration-config.js';
import {
  OPERATION,
  STORY,
  USER,
  serverOf,
  storyUsage,
  writes,
} from './illustration-fixtures.js';

const step = { kind: 'continuation', mode: 'scripted' } as const;

function admissionOver(config: ReturnType<typeof configOver>['config']) {
  const spending = new SpendingService(config.db, config.usage);
  const attempts = new AttemptAdmissionService(
    spending,
    new AttemptRepository(),
    config,
    config.clock,
  );
  return { spending, attempts };
}

/** The refusal admitting a step meets when Usage answers as told; nothing is recorded. */
async function refusalWhen(tell: (usage: FakeUsage) => void, offered = routes) {
  const usage = storyUsage();
  tell(usage);
  const { db, statements } = serverOf({});
  const { config } = configOver(db, { usage, routes: offered });
  const { attempts } = admissionOver(config);
  const refused: unknown = await config.usage.finance
    .financeTransaction(db, (tx, financeLock) =>
      attempts.admit(
        { tx, financeLock },
        { userId: USER },
        { ...step, stepId: STORY, storyId: STORY, number: 1 },
      ),
    )
    .then(
      () => undefined,
      (error: unknown) => error,
    );
  assert.equal(writes(statements, 'insert into', 'story_attempt').length, 0);
  return refused;
}

it('SP-31 SP-32 the operation of each kind of step is capped by the policy, whatever larger maximum is echoed', async () => {
  const steps = (['opening', 'continuation'] as const).flatMap((kind) =>
    (['scripted', 'live'] as const).map((mode) => ({ kind, mode })),
  );
  const { scripted } = routes;
  assert.ok(scripted);
  const live = {
    ...scripted,
    providerId: 'openrouter',
    supplier: 'openrouter',
    capMicrousd: { opening: '3000', continuation: '2000' },
  };
  for (const { kind, mode } of steps) {
    const usage = storyUsage();
    const { db } = scriptedDatabase([
      { statement: 'insert into "story_attempt"', values: [STORY, USER] },
    ]);
    const { config } = configOver(db, { usage, routes: { scripted, live } });
    const policy = config.policy[kind][mode];
    const { spending, attempts } = admissionOver(config);
    attempts.requireAdmissible({
      kind,
      mode,
      maximum: String(BigInt(policy.cap) + 1_000_000n),
    });
    const at = { stepId: STORY, storyId: STORY, number: 1 };
    await spending.inTransaction((funding) =>
      attempts.admit(funding, { userId: USER }, { kind, mode, ...at }),
    );
    const [opened] = usage.inputsOf('openOperation');
    assert.ok(opened);
    assert.deepEqual(
      opened.allocations.map(({ maxMicrousd }) => maxMicrousd),
      [BigInt(policy.cap)],
    );
    assert.equal(opened.maxAttempts, policy.steps);
    assert.equal(opened.actorId, USER);
  }
});

const denied = <R extends string>(reason: R) =>
  ({ status: 'denied', reason }) as const;

it('SP-36: a payer Usage does not know is writing_unavailable', async () => {
  const refused = await refusalWhen((usage) => {
    usage.answer('lockPayer', denied('payer_missing'));
  });
  assert.match(JSON.stringify(refused), /writing_unavailable/);
});

it('SP-36: without a payer the answer is writing_unavailable, also where no writer route is configured', async () => {
  const refused = await refusalWhen((usage) => {
    usage.answer('lockPayer', denied('payer_missing'));
  }, {});
  assert.deepEqual(refused, new Refused({ refused: 'writing_unavailable' }));
});

it('SP-36: a freeze is writing_paused, an allowance used up says so, and a platform limit is writing_unavailable', async () => {
  for (const [reason, code] of [
    ['frozen', /writing_paused/],
    ['account_limit_exceeded', /allowance_used_up/],
    ['platform_limit_exceeded', /writing_unavailable/],
    ['payer_missing', /writing_unavailable/],
  ] as const) {
    const refused = await refusalWhen((usage) => {
      usage.answer('openOperation', denied(reason));
    });
    assert.match(JSON.stringify(refused), code);
  }
});

it('SP-36: any other answer of Usage is a defect, never a refusal to the participant', async () => {
  const cases = [
    await refusalWhen((usage) => {
      usage.answer('lockPayer', denied('invalid_input'));
    }),
    await refusalWhen((usage) => {
      usage.answer('openOperation', denied('invalid_input'));
    }),
    await refusalWhen((usage) => {
      usage.answer('openOperation', {
        status: 'existing',
        operationId: OPERATION,
      });
    }),
  ];
  for (const error of cases) {
    assert.ok(error instanceof Error);
    assert.match(error.message, /^(Usage refused|unexpected operation)/);
  }
});

it('SP-142 a start asking for inspection is refused outside development', () => {
  const refused = { refused: 'inspection_unavailable' };
  assert.deepEqual(inspectionRefusal({ deployment: 'release' }, true), refused);
  assert.equal(
    inspectionRefusal({ deployment: 'development' }, true),
    undefined,
  );
  assert.equal(inspectionRefusal({ deployment: 'release' }, false), undefined);
});

it('SP-122, SP-36: a mode not configured is not offered and a maximum below the cap is refused', () => {
  const { config } = configOver(serverOf({}).db);
  const { cap } = config.policy.continuation.scripted;
  const refused = { refused: 'mode_unavailable' };
  assert.equal(modeRefusal(config, 'scripted'), undefined);
  assert.deepEqual(modeRefusal({ ...config, modes: [] }, 'live'), refused);
  assert.deepEqual(modeRefusal({ ...config, modes: [] }, 'scripted'), refused);
  const { attempts } = admissionOver(config);
  assert.doesNotThrow(() => {
    attempts.requireAdmissible({ ...step, maximum: cap });
  });
  assert.throws(
    () => {
      attempts.requireAdmissible({
        ...step,
        maximum: String(BigInt(cap) - 1n),
      });
    },
    new Refused({ refused: 'maximum_changed', maximum: cap }),
  );
});

it('SP-122 SP-142 SP-32 an opening refused for several reasons names the mode, then inspection, then the maximum', () => {
  const { config } = configOver(serverOf({}).db);
  const asked = {
    kind: 'opening',
    mode: 'live',
    maximum: '0',
    inspect: true,
  } as const;
  const release = { ...config, deployment: 'release' } as const;
  const policy = {
    ...config.policy,
    opening: {
      ...config.policy.opening,
      live: { ...config.policy.opening.live, cap: '5' },
    },
  };
  for (const [settings, refused] of [
    [{ ...release, policy, modes: [] }, 'mode_unavailable'],
    [{ ...release, policy, modes: ['live'] }, 'inspection_unavailable'],
    [{ ...config, policy, modes: ['live'] }, 'maximum_changed'],
  ] as const) {
    assert.equal(admissionRefusal(settings, asked)?.refused, refused);
  }
});

it('SP-202 an attempt in a mode with no writer route is a defect, never a refusal', () => {
  assert.throws(
    () => toUsageAllocation({}, 'live', 1n),
    /no live writer route/,
  );
});
