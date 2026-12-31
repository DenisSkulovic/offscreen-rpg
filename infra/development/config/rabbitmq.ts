// The optional RabbitMQ service: setup, its users file and validation. The virtual host, queues and
// rights are the release's topology file; here are only the logins.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { SECRET, port, secret } from './values.ts';
import { otherOptionalPorts } from './optional-ports.ts';
import { ROLE_FILES } from './role-files.ts';
import type { Role, RoleValues } from './role-files.ts';
import { readPrivateRole, serialize } from './key-value-files.ts';
import {
  assertGeneratedFile,
  createServiceDirectory,
  writeExclusive,
} from './private-files.ts';
import { assertOwnProject, isBasePort } from './checkout.ts';
import type { Compose } from './checkout.ts';

const RABBITMQ_DIR = 'rabbitmq';

const RABBITMQ_USERS = 'users.json';

const RABBITMQ_ROLES = [
  'rabbitmqPorts',
  'rabbitmqApi',
  'rabbitmqBillingWorker',
  'rabbitmqDeveloper',
] as const satisfies Role[];

/** The programs' users, named as in the topology file. */
const PROGRAMS = {
  rabbitmqApi: 'api',
  rabbitmqBillingWorker: 'billing-worker',
} as const;

type ProgramRole = keyof typeof PROGRAMS;

interface Passwords {
  readonly api: string;
  readonly worker: string;
  /** For the management page: sees the queues, takes and sends nothing. */
  readonly developer: string;
}

/**
 * RabbitMQ's password hash: four bytes of salt, then SHA-256 of salt and password. The salt follows
 * from the password, a random secret, so that the file follows from the role files.
 */
function passwordHash(password: string): string {
  const salt = createHash('sha256').update(password).digest().subarray(0, 4);
  const hash = createHash('sha256').update(salt).update(password).digest();
  return Buffer.concat([salt, hash]).toString('base64');
}

/** The definitions file of the users; loaded before the topology file, whose rights name them. */
function usersFile({ api, worker, developer }: Passwords): string {
  const user = (name: string, password: string, tags: string[]) => ({
    name,
    password_hash: passwordHash(password),
    hashing_algorithm: 'rabbit_password_hashing_sha256',
    tags,
  });
  return `${JSON.stringify({
    users: [
      user(PROGRAMS.rabbitmqApi, api, []),
      user(PROGRAMS.rabbitmqBillingWorker, worker, []),
      user('developer', developer, ['monitoring']),
    ],
    // The page shows a user the queues of a virtual host only where it has an entry, here an empty
    // one. The topology file, loaded after this one, declares the same virtual host.
    vhosts: [{ name: 'billing' }],
    permissions: [
      {
        user: 'developer',
        vhost: 'billing',
        configure: '',
        write: '',
        read: '',
      },
    ],
  })}\n`;
}

const brokerUrl = (
  user: string,
  password: string,
  amqpPort: number | string,
): string => `amqp://${user}:${password}@127.0.0.1:${String(amqpPort)}/billing`;

/** The two ports asked for, neither of them in use by this checkout. */
function freePorts(
  root: string,
  compose: Compose,
  requested: string | undefined,
  requestedManagement: string | undefined,
): readonly [number, number] {
  const amqp = port(requested, 'rabbitmq port');
  const management = port(requestedManagement, 'rabbitmq management port');
  if (amqp === management) {
    throw new Error('rabbitmq port and management port must differ');
  }
  if (isBasePort(compose, amqp) || isBasePort(compose, management)) {
    throw new Error('rabbitmq ports must differ from the base ports');
  }
  const taken = otherOptionalPorts(
    root,
    compose.values.COMPOSE_PROJECT_NAME,
    ROLE_FILES.rabbitmqPorts,
  );
  if (taken.includes(amqp) || taken.includes(management)) {
    throw new Error('rabbitmq ports must differ from other optional ports');
  }
  return [amqp, management];
}

/** RabbitMQ setup, once its base configuration is read. */
export function setupRabbitmq(
  root: string,
  compose: Compose,
  requested: string | undefined,
  requestedManagement: string | undefined,
): string {
  const [amqp, management] = freePorts(
    root,
    compose,
    requested,
    requestedManagement,
  );
  const project = compose.values.COMPOSE_PROJECT_NAME;
  const dir = createServiceDirectory(
    root,
    RABBITMQ_DIR,
    RABBITMQ_ROLES.map((role) => ROLE_FILES[role]),
  );
  const passwords = { api: secret(), worker: secret(), developer: secret() };
  writeExclusive(join(dir, RABBITMQ_USERS), usersFile(passwords), 0o444);
  const write = (role: Role, values: Record<string, string | number>) => {
    writeExclusive(join(root, ROLE_FILES[role]), serialize(values), 0o600);
  };
  write('rabbitmqApi', {
    RABBITMQ_URL: brokerUrl(PROGRAMS.rabbitmqApi, passwords.api, amqp),
  });
  write('rabbitmqBillingWorker', {
    RABBITMQ_URL: brokerUrl(
      PROGRAMS.rabbitmqBillingWorker,
      passwords.worker,
      amqp,
    ),
  });
  write('rabbitmqDeveloper', {
    RABBITMQ_DEVELOPER_PASSWORD: passwords.developer,
  });
  write('rabbitmqPorts', {
    COMPOSE_PROJECT_NAME: project,
    RABBITMQ_PORT: amqp,
    RABBITMQ_MANAGEMENT_PORT: management,
  });
  return project;
}

export function validateRabbitmqPorts(
  values: RoleValues<'rabbitmqPorts'>,
  compose: Compose,
): void {
  const name = ROLE_FILES.rabbitmqPorts;
  assertOwnProject(name, values, compose);
  for (const key of ['RABBITMQ_PORT', 'RABBITMQ_MANAGEMENT_PORT'] as const) {
    if (isBasePort(compose, port(values[key], `${name}: ${key}`))) {
      throw new Error(`${name}: ${key} collides with a base port`);
    }
  }
}

/** The password of a program's URL, which must use its own user and the configured port. */
function urlPassword(
  root: string,
  role: ProgramRole,
  { RABBITMQ_URL: url }: RoleValues<ProgramRole>,
): string {
  const password =
    /^amqp:\/\/[a-z-]+:([A-Za-z0-9_-]{43})@/.exec(url)?.[1] ?? '';
  const amqp = readPrivateRole(root, 'rabbitmqPorts').RABBITMQ_PORT;
  if (url !== brokerUrl(PROGRAMS[role], password, amqp) || password === '') {
    throw new Error(
      `${ROLE_FILES[role]}: RABBITMQ_URL does not match this checkout`,
    );
  }
  return password;
}

export function validateRabbitmqUrl(
  root: string,
  role: ProgramRole,
  values: RoleValues<ProgramRole>,
): void {
  urlPassword(root, role, values);
}

export function validateRabbitmqDeveloper(
  values: RoleValues<'rabbitmqDeveloper'>,
): void {
  if (!SECRET.test(values.RABBITMQ_DEVELOPER_PASSWORD)) {
    throw new Error(
      `${ROLE_FILES.rabbitmqDeveloper}: RABBITMQ_DEVELOPER_PASSWORD is malformed`,
    );
  }
}

/** The users file must fit the three role passwords. */
export function admitRabbitmq(root: string): void {
  const password = (role: ProgramRole) =>
    urlPassword(root, role, readPrivateRole(root, role));
  assertGeneratedFile(
    root,
    RABBITMQ_DIR,
    RABBITMQ_USERS,
    usersFile({
      api: password('rabbitmqApi'),
      worker: password('rabbitmqBillingWorker'),
      developer: readPrivateRole(root, 'rabbitmqDeveloper')
        .RABBITMQ_DEVELOPER_PASSWORD,
    }),
  );
}

/** A RabbitMQ port another optional service holds refuses admission. */
export function admitRabbitmqPorts(
  root: string,
  values: RoleValues<'rabbitmqPorts'>,
): void {
  const taken = otherOptionalPorts(
    root,
    values.COMPOSE_PROJECT_NAME,
    ROLE_FILES.rabbitmqPorts,
  );
  if (
    taken.includes(Number(values.RABBITMQ_PORT)) ||
    taken.includes(Number(values.RABBITMQ_MANAGEMENT_PORT))
  ) {
    throw new Error('rabbitmq port collides with another optional port');
  }
}
