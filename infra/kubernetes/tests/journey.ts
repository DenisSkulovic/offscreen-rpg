// The journey of KUB-29 on the local Kind release, by hand: `node infra/kubernetes/tests/journey.ts`.
// It drives the running release through its public address, as a browser would, with the model
// stand-in writing (WL-46). Nothing in it costs money, and no setting of an image is changed for it.
// What a release cannot do by itself yet, it does as the operator, and says so in its output.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:https';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

import { parse } from 'yaml';
import { z } from 'zod';

const environment = z
  .object({ kubeContext: z.string(), hostname: z.string() })
  .parse(
    parse(
      readFileSync(
        join(import.meta.dirname, '../environments/kind.yaml'),
        'utf8',
      ),
    ),
  );
const { kubeContext: CONTEXT, hostname: HOST } = environment;
const WAIT_MS = 240_000;

/** `kubectl` on the Kind cluster and no other. Its output may hold a session, so none is printed. */
function kubectl(args: readonly string[], input?: string): string {
  const { status, stdout, stderr } = spawnSync(
    'kubectl',
    ['--context', CONTEXT, ...args],
    { input, encoding: 'utf8', timeout: WAIT_MS },
  );
  if (status !== 0) {
    throw new Error(`kubectl ${args.slice(0, 4).join(' ')}: ${stderr}`);
  }
  return stdout;
}

const step = (text: string) => {
  console.log(`- ${text}`);
};

/** Retries until it answers something, for what takes the release a moment. */
async function until<T>(
  what: string,
  attempt: () => Promise<T | undefined>,
): Promise<T> {
  const end = Date.now() + WAIT_MS;
  let last: unknown = 'no answer';
  while (Date.now() < end) {
    try {
      const answer = await attempt();
      if (answer !== undefined) {
        return answer;
      }
    } catch (error) {
      if (error instanceof assert.AssertionError) {
        throw error;
      }
      last = error;
    }
    await pause(1_000);
  }
  throw new Error(`${what} did not happen: ${String(last)}`);
}

const workerBuild = z
  .string()
  .min(1)
  .parse(
    kubectl([
      ...['-n', 'storyhand', 'get', 'deploy', 'worker', '-o'],
      'jsonpath={.spec.template.spec.containers[0].env[?(@.name=="WORKER_BUILD_ID")].value}',
    ]),
  );
const apiImage = kubectl([
  ...['-n', 'storyhand', 'get', 'deploy', 'api', '-o'],
  'jsonpath={.spec.template.spec.containers[0].image}',
]);
/** The certificate of the cluster's own CA, which a browser on this machine would be told to trust. */
const ca = Buffer.from(
  kubectl([
    ...['-n', 'edge', 'get', 'secret', 'storyhand-tls'],
    ...['-o', 'jsonpath={.data.ca\\.crt}'],
  ]),
  'base64',
);

// The operator's steps, until the release does them itself.

/** WL-27 is not built: new work goes to a build only once it is made the current one. */
async function makeWorkerCurrent(): Promise<void> {
  await until('the Worker build became current', () =>
    Promise.resolve(
      kubectl([
        ...['-n', 'temporal', 'exec', 'deploy/temporal-admintools', '--'],
        ...['temporal', 'worker', 'deployment', 'set-current-version'],
        ...['--namespace', 'storyhand', '--yes'],
        ...['--deployment-name', 'storyhand-worker'],
        ...['--build-id', workerBuild],
      ]),
    ),
  );
}

/**
 * Sessions of two new people, made by the sign-in package's own code in the API's container, which
 * holds its settings already. Signing in through GitHub itself cannot be done by a program.
 */
function signIn(): { cookies: string[]; userIds: string[] } {
  const script = `
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { betterAuth } from 'better-auth';
import { testUtils } from 'better-auth/plugins';
import { authOptions } from './dist/src/index.js';
const { env } = process;
const database = createDatabase(readDatabaseConfig(env, 'api'), () => {});
const config = { origin: env.APP_ORIGIN, secret: env.BETTER_AUTH_SECRET,
  githubClientId: env.GITHUB_CLIENT_ID, githubClientSecret: env.GITHUB_CLIENT_SECRET };
const auth = betterAuth({ ...authOptions(database.db, config, { warn() {}, error() {} }),
  plugins: [testUtils()] });
const { test } = await auth.$context;
const cookies = [], userIds = [];
for (const name of ['Journey Reader', 'Journey Stranger']) {
  const { id } = await test.saveUser(test.createUser({ name, email: crypto.randomUUID() + '@journey.invalid' }));
  const made = await test.getCookies({ userId: id, domain: '${HOST}' });
  cookies.push(made.map((cookie) => cookie.name + '=' + cookie.value).join('; '));
  userIds.push(id);
}
await database.close();
console.log(JSON.stringify({ cookies, userIds }));
`;
  const output = kubectl(
    [
      ...['-n', 'storyhand', 'exec', '-i', 'deploy/api', '--', 'sh', '-c'],
      'cd /app/packages/platform/authn && exec node --input-type=module',
    ],
    script,
  );
  return z
    .object({ cookies: z.array(z.string()), userIds: z.array(z.string()) })
    .parse(JSON.parse(output));
}

/**
 * An allowance of one dollar for live writing, which no route of a release gives: Usage's own code,
 * as development's `provision-live` calls it, in a Pod that the cluster gives the migration login.
 */
function giveAllowance(userId: string): void {
  const operator = readFileSync(
    join(import.meta.dirname, '../../development/usage-operator.ts'),
    'utf8',
  );
  const script = `${operator}
import { createDatabase, readDatabaseConfig } from '/app/packages/foundation/db/dist/src/index.js';
import { createAdministrationServices } from '/app/packages/commerce/usage/dist/src/public/administration.index.js';
const database = createDatabase(readDatabaseConfig(process.env, 'api'), () => {});
await provisionLive(createAdministrationServices(), database.db, ${JSON.stringify(userId)}, 1_000_000n);
await database.close();
`;
  const name = `journey-operator-${randomUUID().slice(0, 8)}`;
  const container = {
    name,
    image: apiImage,
    stdin: true,
    stdinOnce: true,
    workingDir: '/app/packages/commerce/usage',
    command: ['node', '--input-type=module-typescript'],
    env: [
      {
        name: 'DATABASE_URL',
        valueFrom: {
          secretKeyRef: { name: 'postgres-game-migrate', key: 'uri' },
        },
      },
    ],
    resources: {
      requests: { cpu: '50m', memory: '128Mi' },
      limits: { memory: '512Mi' },
    },
    securityContext: {
      allowPrivilegeEscalation: false,
      capabilities: { drop: ['ALL'] },
    },
  };
  const spec = {
    automountServiceAccountToken: false,
    securityContext: {
      runAsNonRoot: true,
      runAsUser: 1000,
      seccompProfile: { type: 'RuntimeDefault' },
    },
    containers: [container],
  };
  try {
    // The label is what the database admits (PG-7).
    kubectl(
      [
        ...['-n', 'storyhand', 'run', name, '--image', apiImage, '--quiet'],
        ...['--restart=Never', '-i'],
        ...['--labels', 'app.kubernetes.io/name=migration'],
        ...['--overrides', JSON.stringify({ apiVersion: 'v1', spec })],
      ],
      script,
    );
  } finally {
    // It holds the migration login, so it goes also when the run of it failed or timed out.
    kubectl(['-n', 'storyhand', 'delete', 'pod', name, '--ignore-not-found']);
  }
}

// The public address, as a browser uses it.

interface Answer {
  readonly status: number;
  readonly text: string;
}

interface Person {
  readonly cookie: string;
  ownerTag: string;
}

function send(
  person: Person | undefined,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<Answer> {
  const sent = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((done, fail) => {
    const outgoing = request(
      {
        host: '127.0.0.1',
        servername: HOST,
        port: 443,
        ca,
        method,
        path,
        timeout: 30_000,
        headers: {
          host: HOST,
          origin: `https://${HOST}`,
          ...(person && { cookie: person.cookie }),
          ...(person?.ownerTag && { 'x-offscreen-owner': person.ownerTag }),
          ...(sent && { 'content-type': 'application/json' }),
        },
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => (text += chunk));
        response.on('end', () => {
          done({ status: response.statusCode ?? 0, text });
        });
        response.on('error', fail);
      },
    );
    outgoing.on('timeout', () => outgoing.destroy(new Error('no answer')));
    outgoing.on('error', fail);
    outgoing.end(sent);
  });
}

/** The answer, asked again while the release gives none or a 5xx; a refusal is returned at once. */
const ask = (...request: Parameters<typeof send>) =>
  until(`${request[1]} ${request[2]}`, async () => {
    const answer = await send(...request);
    if (answer.status >= 500) {
      throw new Error(`${String(answer.status)} ${answer.text}`);
    }
    return answer;
  });

async function read<T>(
  schema: z.ZodType<T>,
  person: Person,
  path: string,
): Promise<T> {
  const answer = await ask(person, 'GET', path);
  assert.ok(answer.status < 300, `GET ${path}: ${String(answer.status)}`);
  return schema.parse(JSON.parse(answer.text));
}

/** A command, sent again with the same content while a restarted part comes back. */
async function command(
  person: Person,
  path: string,
  body: unknown,
): Promise<void> {
  const answer = await ask(person, 'POST', path, body);
  assert.ok(answer.status < 300, `${String(answer.status)} ${answer.text}`);
}

const passage = z.object({ number: z.number(), text: z.string() });
const view = z.object({
  passage: passage.nullable(),
  mayChoose: z.boolean(),
  setup: z
    .object({
      commands: z.object({
        beginStory: z
          .object({ setup: z.number(), revision: z.number() })
          .optional(),
      }),
    })
    .optional(),
});

const published = (person: Person, story: string, number: number) =>
  until(`passage ${String(number)}`, async () => {
    const now = await read(view, person, `/api/stories/${story}`);
    return now.passage?.number === number ? now.passage : undefined;
  });

async function beginStory(
  person: Person,
): Promise<{ story: string; text: string }> {
  const clientKey = randomUUID();
  await command(person, '/api/stories', {
    clientKey,
    mode: 'live',
    prompt: 'A lighthouse keeper hears a second bell.',
  });
  const story = await until('the setup', async () => {
    const start = await read(
      z.object({ state: z.string(), storyId: z.string().optional() }),
      person,
      `/api/stories/starts/${clientKey}`,
    );
    return start.state === 'set_up' ? start.storyId : undefined;
  });
  const { setup } = await read(view, person, `/api/stories/${story}`);
  const offered = setup?.commands.beginStory;
  assert.ok(offered, 'no first passage is offered');
  await command(
    person,
    `/api/stories/${story}/setups/${String(offered.setup)}/first-passage`,
    { revision: offered.revision },
  );
  return { story, text: (await published(person, story, 1)).text };
}

/** Chooses the first option, and answers the passage that follows. */
async function writeOn(
  person: Person,
  story: string,
  current: number,
): Promise<string> {
  await until('the next step', async () => {
    const now = await read(view, person, `/api/stories/${story}`);
    return now.mayChoose ? now : undefined;
  });
  await command(
    person,
    `/api/stories/${story}/passages/${String(current)}/choice`,
    { option: 0 },
  );
  return (await published(person, story, current + 1)).text;
}

/** Every passage reads back as it was written, by the API, and the latest one on the page. */
async function readBack(
  person: Person,
  story: string,
  texts: readonly string[],
): Promise<void> {
  for (const [index, text] of texts.entries()) {
    const path = `/api/stories/${story}/passages/${String(index + 1)}`;
    const answer = await read(
      z.looseObject({ text: z.string() }),
      person,
      path,
    );
    assert.equal(answer.text, text, `passage ${String(index + 1)}`);
  }
  const page = await ask(person, 'GET', `/stories/${story}`);
  assert.equal(page.status, 200);
  assert.ok(page.text.includes(mark(texts.at(-1))), 'the page lacks the text');
}

/** The words of a scripted passage that no other passage has. */
const mark = (text = '') => /Scripted reply \d+\./.exec(text)?.[0] ?? text;

async function refused(
  stranger: Person,
  story: string,
  latest: string | undefined,
): Promise<void> {
  const paths = [
    `/api/stories/${story}`,
    `/api/stories/${story}/passages`,
    `/api/stories/${story}/passages/1`,
  ];
  for (const path of paths) {
    assert.equal((await send(stranger, 'GET', path)).status, 404, path);
    assert.equal((await send(undefined, 'GET', path)).status, 401, path);
  }
  const choice = await send(
    stranger,
    'POST',
    `/api/stories/${story}/passages/1/choice`,
    { option: 0 },
  );
  assert.equal(choice.status, 404, choice.text);
  // The page is streamed, so its status is sent before the story is read: what counts is its text.
  const page = await ask(stranger, 'GET', `/stories/${story}`);
  assert.equal(page.status, 200);
  assert.ok(
    !page.text.includes(mark(latest)),
    'a stranger’s page shows the text',
  );
}

// The parts that are stopped once, each while the story waits for its next step.

async function stopOnce(namespace: string, selector: string): Promise<void> {
  const pods = ['-n', namespace, 'pod', '-l', selector];
  assert.match(kubectl(['delete', ...pods]), /deleted/, selector);
  // Until the new Pods are there, `wait` fails, and is asked again.
  await until(`${selector} came back`, () =>
    Promise.resolve(
      kubectl(['wait', '--for=condition=Ready', '--timeout=5s', ...pods]),
    ),
  );
}

const STOPPED = [
  ['Web', 'storyhand', 'app.kubernetes.io/name=web'],
  ['API', 'storyhand', 'app.kubernetes.io/name=api'],
  ['Worker', 'storyhand', 'app.kubernetes.io/name=worker'],
  [
    'Temporal',
    'temporal',
    'app.kubernetes.io/instance=temporal,app.kubernetes.io/component in (frontend,history,matching,worker)',
  ],
  ['database', 'postgres', 'cnpg.io/cluster=postgres'],
] as const;

async function journey(): Promise<void> {
  await makeWorkerCurrent();
  step('operator: the Worker build is current (WL-27 is not built)');
  const { cookies, userIds } = signIn();
  const [reader, stranger] = cookies.map((cookie): Person => ({
    cookie,
    ownerTag: '',
  }));
  assert.ok(reader && stranger);
  for (const person of [reader, stranger]) {
    person.ownerTag = (
      await read(z.object({ ownerTag: z.string() }), person, '/api/me')
    ).ownerTag;
  }
  step('two new people are signed in');
  const [writer] = userIds;
  assert.ok(writer);
  giveAllowance(writer);
  step('operator: the one who writes has an allowance');
  const { story, text } = await beginStory(reader);
  const texts = [text];
  step(`a story began: ${story}`);
  texts.push(await writeOn(reader, story, texts.length));
  await readBack(reader, story, texts);
  step('it was written on and read back, by the API and on its page');
  await refused(stranger, story, texts.at(-1));
  step('another person, and nobody, are refused it');
  for (const [name, namespace, selector] of STOPPED) {
    await stopOnce(namespace, selector);
    texts.push(await writeOn(reader, story, texts.length));
    await readBack(reader, story, texts);
    step(`the ${name} was stopped once; the story went on`);
  }
  console.log(
    `PASS: ${String(texts.length)} passages. Not tried: signing in through GitHub, and a fork, which is not built.`,
  );
}

await journey();
