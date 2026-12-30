import assert from 'node:assert/strict';
import { test } from 'vitest';
import { stripVTControlCharacters } from 'node:util';
import { formatInfraResult } from './infra-presentation.mjs';

const MALICIOUS = 'SECRET_ECHO_INJECTED_DO_NOT_PRINT';
const ANSI = '\x1b[31m';

function assertNoLeak(text) {
  assert.equal(text.includes(MALICIOUS), false);
  assert.equal(text.includes(ANSI), false);
  assert.equal(stripVTControlCharacters(text), text);
  assert.equal(text.includes('argv'), false);
  assert.match(text, /^OFFSCREEN\nPLATFORM/m);
}

function assertNarrowBodyLines(text, maxCols = 40) {
  for (const line of text.split('\n')) {
    if (line.startsWith('next:')) {
      continue;
    }
    assert.ok(
      line.length <= maxCols,
      `line too wide (${line.length}): ${line}`,
    );
  }
}

test('status formats absent cluster and absent services', () => {
  const text = formatInfraResult(
    'status',
    'release',
    {
      ok: true,
      phase: 'status',
      profileId: 'release',
      contextName: 'kind-offscreen-release',
      cluster: 'absent',
      selectedServices: ['postgres', 'gateway'],
      services: {
        postgres: { state: 'not-installed', detail: MALICIOUS },
        gateway: { state: 'not-installed', detail: MALICIOUS },
      },
    },
    { services: 'postgres,gateway' },
  );
  assertNoLeak(text);
  assertNarrowBodyLines(text);
  assert.match(text, /cluster: ABSENT/);
  assert.match(text, /postgres ABSENT/);
  assert.match(text, /gateway ABSENT/);
  assert.match(text, /counts: absent 2/);
  assert.doesNotMatch(text, /healthy/i);
  assert.match(
    text,
    /next: node infra\/environments\/infra-cli\.mjs status --env release/,
  );
});

test('status formats unreadable cluster as unknown service states', () => {
  const text = formatInfraResult('status', 'release', {
    ok: true,
    cluster: 'unreadable',
    contextName: 'kind-offscreen-release',
    selectedServices: ['postgres'],
    services: {
      postgres: { state: 'unreadable', detail: MALICIOUS },
    },
  });
  assertNoLeak(text);
  assert.match(text, /cluster: UNREADABLE/);
  assert.match(text, /postgres UNKNOWN/);
  assert.match(text, /counts: unknown 1/);
});

test('status mixed ready and not-ready counts', () => {
  const text = formatInfraResult('status', 'release', {
    ok: true,
    cluster: 'present',
    contextName: 'kind-offscreen-release',
    selectedServices: ['postgres', 'gateway'],
    services: {
      postgres: { state: 'installed' },
      gateway: { state: 'not-ready', detail: 'stale deployment' },
    },
  });
  assertNoLeak(text);
  assert.match(text, /postgres READY/);
  assert.match(text, /gateway NOT READY/);
  assert.match(text, /counts: ready 1 not ready 1/);
  assert.doesNotMatch(text, /all healthy/i);
});

test('status with empty selection', () => {
  const text = formatInfraResult('status', 'release', {
    ok: true,
    cluster: 'present',
    contextName: 'kind-offscreen-release',
    selectedServices: [],
    services: {},
  });
  assert.match(text, /services: none selected/);
  assert.match(text, /counts: none observed/);
});

test('status refusal omits refusal message', () => {
  const text = formatInfraResult('status', 'release', {
    ok: false,
    phase: 'selection',
    refusals: [
      {
        id: 'invalid-services',
        message: `Refusing ${MALICIOUS}`,
      },
    ],
  });
  assertNoLeak(text);
  assert.match(text, /result: REFUSED/);
  assert.match(text, /refusals: invalid-services/);
});

test('parse-level payload never prints raw message', () => {
  const text = formatInfraResult(
    'status',
    'release',
    { ok: false, message: MALICIOUS },
    { contextName: 'kind-offscreen-release' },
  );
  assertNoLeak(text);
  assert.match(text, /reason: parse-error/);
});

test('malicious phase detail in status never printed', () => {
  const text = formatInfraResult('status', 'release', {
    ok: true,
    cluster: 'present',
    contextName: 'kind-offscreen-release',
    selectedServices: ['postgres'],
    services: {
      postgres: {
        state: 'not-ready',
        detail: `{"password":"${MALICIOUS}"}`,
      },
    },
  });
  assertNoLeak(text);
  assert.match(text, /postgres NOT READY/);
});
