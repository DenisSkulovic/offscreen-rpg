// Specification tests of the development configuration: the optional RabbitMQ service (DEV-80).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { test, vi } from 'vitest';
import { z } from 'zod';
import { projectName } from '../config/checkout.ts';
import { emit } from '../config/emit.ts';
import { readRole } from '../config/role.ts';
import { setupService } from '../config/services.ts';
import type * as HostIdentity from '../host-identity.ts';
import { ROLES, dbOnly, lines, read, write } from './config.fixture.ts';

vi.mock('node:fs', async () =>
  (await import('./memory-files.ts')).memoryFiles(),
);
vi.mock('../host-identity.ts', async (original) => ({
  ...(await original<typeof HostIdentity>()),
  validateIdentity: () => undefined,
}));

const DIR = join('.offscreen-dev-runtime', 'rabbitmq');

function withRabbitmq(): string {
  const dir = dbOnly();
  setupService(dir, 'rabbitmq', '15672', '25672');
  return dir;
}

const Users = z.object({
  users: z.array(
    z.object({
      name: z.string(),
      password_hash: z.string(),
      tags: z.array(z.string()),
    }),
  ),
});

/** RabbitMQ's own form: four bytes of salt, then SHA-256 of the salt and the password. */
const verifies = (password: string, hash: string): boolean => {
  const bytes = Buffer.from(hash, 'base64');
  const salt = bytes.subarray(0, 4);
  return createHash('sha256')
    .update(salt)
    .update(password)
    .digest()
    .equals(bytes.subarray(4));
};

test('DEV-80 setupService creates four private role files and a users file of hashes', () => {
  const dir = withRabbitmq();
  const mode = (name: string) => statSync(join(dir, name)).mode & 0o777;
  for (const name of ['ports', 'api', 'billing-worker', 'developer']) {
    assert.equal(mode(`.env.rabbitmq.${name}`), 0o600, name);
  }
  assert.equal(mode(DIR), 0o700);
  assert.equal(mode(join(DIR, 'users.json')), 0o444);
  assert.equal(
    read(dir, '.env.rabbitmq.ports'),
    `COMPOSE_PROJECT_NAME=${projectName(dir)}\nRABBITMQ_PORT=15672\nRABBITMQ_MANAGEMENT_PORT=25672\n`,
  );
  const api = new URL(readRole(dir, 'rabbitmqApi').RABBITMQ_URL);
  const worker = new URL(readRole(dir, 'rabbitmqBillingWorker').RABBITMQ_URL);
  const developer = readRole(
    dir,
    'rabbitmqDeveloper',
  ).RABBITMQ_DEVELOPER_PASSWORD;
  assert.equal(api.href, `amqp://api:${api.password}@127.0.0.1:15672/billing`);
  assert.equal(
    worker.href,
    `amqp://billing-worker:${worker.password}@127.0.0.1:15672/billing`,
  );
  const passwords = [api.password, worker.password, developer];
  assert.equal(new Set(passwords).size, 3);
  const text = read(dir, join(DIR, 'users.json'));
  for (const password of passwords) {
    assert.ok(!text.includes(password));
  }
  const { users } = Users.parse(JSON.parse(text));
  assert.deepEqual(
    users.map(({ name, tags, password_hash: hash }, index) => [
      name,
      tags,
      verifies(passwords[index] ?? '', hash),
    ]),
    [
      ['api', [], true],
      ['billing-worker', [], true],
      ['developer', ['monitoring'], true],
    ],
  );
});

test('DEV-80 a users file that does not fit the role files is refused', () => {
  const dir = withRabbitmq();
  write(
    dir,
    '.env.rabbitmq.api',
    `RABBITMQ_URL=amqp://api:${'p'.repeat(43)}@127.0.0.1:15672/billing\n`,
  );
  assert.throws(() => emit(dir, 'rabbitmqPorts'), /users\.json/);
});

test('DEV-80 a second setup, or a port of another service, changes nothing', () => {
  const dir = withRabbitmq();
  assert.throws(
    () => setupService(dir, 'rabbitmq', '15673', '25673'),
    /already exists/,
  );
  assert.throws(
    () => setupService(dir, 'redis', '25672'),
    /differ from other optional ports/,
  );
  const fresh = dbOnly();
  assert.throws(
    () => setupService(fresh, 'rabbitmq', '15672', '15672'),
    /must differ/,
  );
});

test('rabbitmq role emissions carry only their own keys and no broker login is in API or Web', () => {
  const dir = withRabbitmq();
  const keys = (role: string) =>
    lines(dir, role).map((entry) => entry.split('=')[0]);
  assert.deepEqual(keys('rabbitmqPorts'), [
    'COMPOSE_PROJECT_NAME',
    'RABBITMQ_PORT',
    'RABBITMQ_MANAGEMENT_PORT',
  ]);
  assert.deepEqual(keys('rabbitmqApi'), ['RABBITMQ_URL']);
  for (const role of ROLES) {
    assert.doesNotMatch(emit(dir, role), /RABBITMQ/, role);
  }
});
