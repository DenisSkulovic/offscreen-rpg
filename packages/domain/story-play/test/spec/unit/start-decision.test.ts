// Specification: what a start is refused with, from Stories' answer, the story's setting and the
// deployment (SP-12, SP-16, SP-39, SP-142), and what a start offer refuses (SP-200). The creation,
// the locks and the writes are proved in starting.integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  creationRefusal,
  inspectionRefusal,
  repeatedStartRefusal,
  valueRefusal,
} from '../../../src/commands/start-decision.js';
import { readStartOffer } from '../../../src/reads/start-offer.js';
import { configOver } from './illustration-config.js';

it('SP-16 SP-39 what Stories answers to a creation is the start’s own refusal', () => {
  for (const [kind, refused] of [
    ['operation-conflict', 'start_conflict'],
    ['not-available', 'not_found'],
    ['copy-first', 'not_found'],
    ['invalid', 'invalid_input'],
  ] as const) {
    assert.deepEqual(valueRefusal(kind), { refused });
  }
});

it('SP-12 SP-39 a creation Stories refuses names the profile only when the profile is why', () => {
  type Outcome = Parameters<typeof creationRefusal>[0]['outcome'];
  const cases: [Outcome, string][] = [
    [{ kind: 'operation-conflict' }, 'start_conflict'],
    [{ kind: 'copy-first' }, 'profile_unavailable'],
    [
      { kind: 'not-available', subject: { kind: 'profile' } },
      'profile_unavailable',
    ],
    [
      {
        kind: 'not-available',
        subject: { kind: 'reference', position: 0 },
      },
      'not_found',
    ],
    [{ kind: 'not-available' }, 'not_found'],
  ];
  for (const [outcome, refused] of cases) {
    assert.deepEqual(creationRefusal({ outcome }), { refused });
  }
});

it('SP-16 a repeated start is a conflict when it asks for another mode or inspection than the story has', () => {
  const setting = { mode: 'scripted', inspect: false } as const;
  assert.equal(repeatedStartRefusal({ mode: 'scripted' }, setting), undefined);
  for (const input of [
    { mode: 'live' },
    { mode: 'scripted', inspect: true },
  ] as const) {
    assert.deepEqual(repeatedStartRefusal(input, setting), {
      refused: 'start_conflict',
    });
  }
  const inspected = { ...setting, inspect: true };
  assert.equal(
    repeatedStartRefusal({ mode: 'scripted', inspect: true }, inspected),
    undefined,
  );
  assert.deepEqual(repeatedStartRefusal({ mode: 'scripted' }, undefined), {
    refused: 'start_conflict',
  });
});

it('SP-142 a start asking for inspection is refused outside development', () => {
  const refused = { refused: 'inspection_unavailable' };
  assert.deepEqual(inspectionRefusal({ inspect: true }, 'release'), refused);
  assert.equal(inspectionRefusal({ inspect: true }, 'development'), undefined);
  assert.equal(inspectionRefusal({}, 'release'), undefined);
});

it('SP-200 SP-98 the start offer is the policy’s maximum alone, read without the database, and only for an offered mode', () => {
  const { config } = configOver(scriptedDatabase().db);
  assert.deepEqual(readStartOffer(config, 'scripted'), {
    maximum: config.policy.opening.scripted.cap,
  });
  assert.deepEqual(readStartOffer(config, 'live'), {
    refused: 'mode_unavailable',
  });
  assert.deepEqual(readStartOffer(config, 'slow'), {
    refused: 'invalid_input',
  });
});
