// The alerts of the development Grafana group (infra/platform/observability/dev/REQUIREMENTS.md) on a
// disposable copy of it, with the limits of its rules file shortened. Grafana evaluates a rule every ten
// seconds at the most often, so a case that waits for the alert itself takes up to half a minute.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, onTestFinished, test, vi } from 'vitest';
import { z } from 'zod';
import { DevGroup } from './dev-group.fixture.ts';
import { ROOT, run } from './disposable-group.fixture.ts';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 420_000 });

const RULES =
  'infra/platform/observability/dev/provisioning/alerting/rules.yaml';
const PROGRAMS = ['worker', 'api'] as const;
type Program = (typeof PROGRAMS)[number];
const uid = (program: Program) => `offscreen-silent-${program}`;
const NAMES = { worker: /Worker/, api: /API/ };
const FAILURES = ['passages', 'requests'] as const;
type Failing = (typeof FAILURES)[number];
const failureUid = (failing: Failing) => `offscreen-failed-${failing}`;
const FAILURE_PROGRAM = fileURLToPath(
  new URL('dev-group-failure-program.ts', import.meta.url),
);
const PROGRAM = fileURLToPath(
  new URL('dev-group-alert-program.ts', import.meta.url),
);

/** The limits of the rules file, and what the copy has instead. */
const SHORTENED = [
  ['interval: 30s', 'interval: 10s'],
  ['for: 1m', 'for: 0s'],
  ['[2m]', '[5s]'],
  ['[2d:1m]', '[5m:1s]'],
  ['$B + 30', '$B + 2'],
] as const;

let group: DevGroup;

beforeAll(async () => {
  group = await DevGroup.create();
  if (existsSync(join(ROOT, RULES))) {
    let rules = readFileSync(join(ROOT, RULES), 'utf8');
    for (const [limit, short] of SHORTENED) {
      assert.ok(rules.includes(limit), `the rules have no ${limit}`);
      rules = rules.replaceAll(limit, () => short);
    }
    group.files.write(RULES, rules);
  }
  await group.start();
});

afterAll(() => group.files.remove());

const programArguments = (program: Program, mode: 'run' | 'stop' | 'crash') => [
  PROGRAM,
  JSON.stringify({
    endpoint: `http://127.0.0.1:${group.ports.otlp}`,
    program,
    mode,
  }),
];

/** Ends each program as `mode` says of it, and waits until their silence is longer than the limit. */
async function ran(
  mode: 'stop' | 'crash' | ((program: Program) => 'stop' | 'crash'),
): Promise<void> {
  await Promise.all(
    PROGRAMS.map((program) =>
      run(
        process.execPath,
        programArguments(
          program,
          typeof mode === 'function' ? mode(program) : mode,
        ),
        { timeout: 60_000 },
      ),
    ),
  );
  await new Promise((resolve) => setTimeout(resolve, 7_000));
}

const Rule = z.object({
  uid: z.string(),
  title: z.string(),
  provenance: z.string(),
  data: z.array(
    z.object({
      refId: z.string(),
      datasourceUid: z.string(),
      model: z.record(z.string(), z.unknown()),
    }),
  ),
});

const rules = async () =>
  z
    .array(Rule)
    .parse(JSON.parse(await group.read('/api/v1/provisioning/alert-rules')));

const Answer = z.object({
  results: z.record(
    z.string(),
    z.object({
      frames: z.array(
        z.object({ data: z.object({ values: z.array(z.array(z.number())) }) }),
      ),
    }),
  ),
});

/** What each part of a rule gives now, by its refId; none where it has no data. */
async function asked(id: string): Promise<Record<string, number[]>> {
  const rule = (await rules()).find((each) => each.uid === id);
  assert.ok(rule, `Grafana has no rule ${id}`);
  const { status, text } = await group.grafana('/api/ds/query', {
    body: {
      from: 'now-10m',
      to: 'now',
      queries: rule.data.map(({ refId, datasourceUid, model }) => ({
        ...model,
        refId,
        datasource: { uid: datasourceUid },
      })),
    },
  });
  assert.equal(status, 200, text);
  return Object.fromEntries(
    Object.entries(Answer.parse(JSON.parse(text)).results).map(
      ([refId, { frames }]) => [
        refId,
        frames.flatMap(({ data }) => data.values.at(-1) ?? []),
      ],
    ),
  );
}

/** What a rule decides now: 1 for a program that it would alert about, 0 for one it saw and would not. */
const decided = async (program: Program) => (await asked(uid(program))).C;

const Alerts = z.object({
  data: z.object({
    groups: z.array(
      z.object({
        rules: z.array(
          z.object({
            name: z.string(),
            health: z.string(),
            alerts: z
              .array(
                z.object({
                  state: z.string(),
                  activeAt: z.string().optional(),
                  labels: z.record(z.string(), z.string()),
                  annotations: z.record(z.string(), z.string()),
                }),
              )
              .default([]),
          }),
        ),
      }),
    ),
  }),
});

async function evaluated() {
  const { data } = Alerts.parse(
    JSON.parse(await group.read('/api/prometheus/grafana/api/v1/rules')),
  );
  return data.groups.flatMap((each) => each.rules);
}

const raised = async () =>
  (await evaluated())
    .flatMap((rule) => rule.alerts)
    .filter(({ state }) => state === 'Alerting');

const within = <T>(check: () => Promise<T>) =>
  vi.waitFor(check, { timeout: 45_000, interval: 1000 });

test('OBG-51 Grafana has the rules of the files, which the interface cannot change', async () => {
  const loaded = await rules();
  assert.deepEqual(
    loaded.map((rule) => [rule.uid, rule.provenance]).sort(),
    [...PROGRAMS.map(uid), ...FAILURES.map(failureUid)]
      .map((id) => [id, 'file'])
      .sort(),
  );
});

/** What each rule decides, asked of all of them until it is what `expected` says. */
const decidedByAll = (expected: (program: Program) => number) =>
  within(async () => {
    for (const program of PROGRAMS) {
      assert.deepEqual(await decided(program), [expected(program)], program);
    }
  });

test('OBG-54 a Worker or an API that was stopped on purpose raises no alert', async () => {
  await ran('stop');
  await decidedByAll(() => 0);
});

test('OBG-54 a Worker or an API that ended without a stop, after an earlier orderly one, raises an alert, and the one that was stopped raises none', async () => {
  await ran('stop');
  for (const crashed of PROGRAMS) {
    await ran((program) => (program === crashed ? 'crash' : 'stop'));
    await decidedByAll((program) => (program === crashed ? 1 : 0));
  }
});

test('OBG-53 OBG-54 a silent program raises one alert, which names it, since when and where to look, and ends when that program reports again', async () => {
  await ran('crash');
  const alerts = await within(async () => {
    const found = await raised();
    assert.deepEqual(
      found.map(({ labels }) => labels.program).sort(),
      [...PROGRAMS].sort(),
    );
    return found;
  });
  for (const { labels, annotations } of alerts) {
    const program = PROGRAMS.find((each) => each === labels.program);
    assert.ok(program, 'an alert names no program');
    assert.match(annotations.summary ?? '', NAMES[program]);
    assert.match(annotations.since ?? '', /\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
    assert.match(
      annotations.where ?? '',
      new RegExp(`service_name="game-${program}"`),
    );
  }
  // A query that fails keeps the last state, so only its health shows it.
  assert.deepEqual(
    (await evaluated()).map(({ health }) => health),
    [...PROGRAMS, ...FAILURES].map(() => 'ok'),
  );
  const again = PROGRAMS.map((program) =>
    spawn(process.execPath, programArguments(program, 'run'), {
      stdio: 'ignore',
    }),
  );
  onTestFinished(() => {
    for (const child of again) {
      child.kill('SIGKILL');
    }
  });
  await within(async () => {
    assert.deepEqual(await raised(), []);
  });
});

interface Ended {
  requests?: {
    count: number;
    status: number;
    route?: string;
    outcome?: 'aborted';
  }[];
  passages?: {
    count: number;
    reason?: string;
    stepKind?: 'setup' | 'opening';
  }[];
}

/** Notes what happened: a passage with no reason was published. */
async function happened({ requests = [], passages = [] }: Ended) {
  await run(
    process.execPath,
    [
      FAILURE_PROGRAM,
      JSON.stringify({
        endpoint: `http://127.0.0.1:${group.ports.otlp}`,
        requests: requests.map((each) => ({
          route: '/api/stories',
          outcome: 'completed',
          ...each,
        })),
        passages: passages.map((each) => ({
          stepKind: 'continuation',
          outcome: each.reason === undefined ? 'published' : 'failed',
          ...each,
        })),
      }),
    ],
    { timeout: 60_000 },
  );
}

/** Waits until a rule has counted this many failures among this many that ended, and decides so. */
const counted = (
  failing: Failing,
  [failed, ended, alert]: readonly [number, number, 0 | 1],
) =>
  within(async () => {
    const { A, B, C } = await asked(failureUid(failing));
    assert.deepEqual([A, B, C], [[failed], [ended], [alert]], failing);
  });

const raisedFailures = async () =>
  (await evaluated())
    .flatMap((rule) => rule.alerts)
    .filter(({ state, labels }) => state === 'Alerting' && 'failing' in labels)
    .sort((a, b) =>
      (a.labels.failing ?? '').localeCompare(b.labels.failing ?? ''),
    );

test('OBG-57 OBG-58 a single failure raises no alert, and what is no failure is not counted', async () => {
  await happened({
    passages: [
      { count: 1, reason: 'model_failure' },
      { count: 5, reason: 'cancelled' },
      { count: 5, reason: 'paused' },
      { count: 5, reason: 'model_failure', stepKind: 'setup' },
    ],
    requests: [
      { count: 1, status: 500 },
      { count: 5, status: 429 },
      { count: 5, status: 503, outcome: 'aborted' },
      { count: 5, status: 503, route: '/healthz/ready' },
    ],
  });
  await counted('passages', [1, 1, 0]);
  await counted('requests', [1, 6, 0]);
});

test('OBG-57 OBG-58 enough failures that are a small share raise no alert', async () => {
  await happened({
    passages: [{ count: 3, reason: 'deadline' }, { count: 20 }],
    requests: [
      { count: 5, status: 503 },
      { count: 200, status: 200 },
    ],
  });
  await counted('passages', [4, 24, 0]);
  await counted('requests', [6, 211, 0]);
});

test('OBG-53 OBG-57 OBG-58 many failures that are a large share raise one alert each, which ends when the share is small again', async () => {
  await happened({
    passages: [{ count: 10, reason: 'work_limit' }],
    requests: [{ count: 30, status: 502 }],
  });
  await counted('passages', [14, 34, 1]);
  await counted('requests', [36, 241, 1]);
  const alerts = await within(async () => {
    const found = await raisedFailures();
    assert.deepEqual(
      found.map(({ labels }) => labels.failing),
      [...FAILURES],
    );
    return found;
  });
  const places = [
    ['Storyteller attempts ended per interval', '{service_name="game-worker"}'],
    ['API 5xx responses per second', 'service_name="game-api"'],
  ] as const;
  for (const [index, { annotations }] of alerts.entries()) {
    const [panel, query] = places[index] ?? ['', ''];
    assert.match(annotations.summary ?? '', /fail/);
    assert.match(annotations.since ?? '', /\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
    assert.ok(annotations.where?.includes(panel), annotations.where);
    assert.ok(annotations.where.includes(query), annotations.where);
  }
  await happened({
    passages: [{ count: 100 }],
    requests: [{ count: 1000, status: 200 }],
  });
  await within(async () => {
    assert.deepEqual(await raisedFailures(), []);
  });
});

test('OBG-51 a restart leaves one of each rule, and a rule changed in its file is changed', async () => {
  assert.ok(existsSync(join(group.files.folder, RULES)), 'there are no rules');
  const text = readFileSync(join(group.files.folder, RULES), 'utf8');
  group.files.write(
    RULES,
    text.replace(/title: .*/, 'title: Changed in the checkout'),
  );
  await group.files.compose('restart', 'grafana');
  await group.ready();
  const titles = (await rules()).map((rule) => [rule.uid, rule.title]).sort();
  assert.deepEqual(titles, [
    [failureUid('passages'), 'Too many passages fail'],
    [failureUid('requests'), 'Too many requests fail'],
    [uid('api'), 'The API reports nothing'],
    [uid('worker'), 'Changed in the checkout'],
  ]);
});

test.todo(
  'OBG-55 a silent Web raises one alert, and one stopped on purpose raises none',
);
