// Specification tests of the development configuration: the optional Temporal dev server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { setupHost } from '../config/host.mjs';
import { setupService } from '../config/services.mjs';
import { projectName } from '../config/checkout.mjs';
import { SENTINEL, emit } from '../config/emit.mjs';
import { checkout, dbOnly, lines, options, write } from './config.fixture.mjs';

const TEMPORAL_FILE = '.env.temporal.ports';

test('temporal setup writes only a private project-bound ports file with no secret material', () => {
  const dir = checkout();
  setupHost(dir, options());
  const project = setupService(dir, 'temporal', {
    port: '17233',
    uiPort: '18233',
  });
  assert.equal(project, projectName(dir));
  assert.equal(statSync(join(dir, TEMPORAL_FILE)).mode & 0o777, 0o600);
  assert.equal(
    readFileSync(join(dir, TEMPORAL_FILE), 'utf8'),
    `COMPOSE_PROJECT_NAME=${project}\nTEMPORAL_PORT=17233\nTEMPORAL_UI_PORT=18233\n`,
  );
  assert.ok(!existsSync(join(dir, '.offscreen-dev-runtime', 'redis')));
  assert.deepEqual(
    lines(dir, 'temporalPorts').map((entry) => entry.split('=')[0]),
    ['COMPOSE_PROJECT_NAME', 'TEMPORAL_PORT', 'TEMPORAL_UI_PORT'],
  );
  assert.ok(
    emit(dir, 'temporalPorts', { admit: true }).endsWith(`${SENTINEL}\0`),
  );
  for (const role of ['api', 'web', 'compose', 'postgres', 'migrate'])
    for (const entry of lines(dir, role))
      assert.ok(!/TEMPORAL/.test(entry), `${role} ${entry}`);
});

test('redis setup and admission refuse a configured temporal port and vice versa, without self-collision', () => {
  const dir = dbOnly();
  setupService(dir, 'temporal', { port: '17233', uiPort: '18233' });
  for (const taken of ['17233', '18233'])
    assert.throws(
      () => setupService(dir, 'redis', { port: taken }),
      /other optional/,
    );
  setupService(dir, 'redis', { port: '16379' });
  assert.ok(emit(dir, 'redisPorts', { admit: true }).endsWith(`${SENTINEL}\0`));
  assert.ok(
    emit(dir, 'temporalPorts', { admit: true }).endsWith(`${SENTINEL}\0`),
  );
  // A later conflicting redis port file is caught at temporal admission.
  write(
    dir,
    '.env.redis.ports',
    `COMPOSE_PROJECT_NAME=${projectName(dir)}\nREDIS_PORT=18233\n`,
  );
  assert.throws(
    () => emit(dir, 'temporalPorts', { admit: true }),
    /another optional port/,
  );
  assert.ok(emit(dir, 'temporalPorts').endsWith(`${SENTINEL}\0`));
});
