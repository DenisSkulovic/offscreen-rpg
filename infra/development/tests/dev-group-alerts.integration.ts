// The alerts of the development Grafana group (infra/platform/observability/dev/REQUIREMENTS.md) on a
// disposable copy of it, with the limits of its rules file shortened. Grafana evaluates a rule every ten
// seconds at the most often, so a case that waits for the alert itself takes up to half a minute.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, onTestFinished, test, vi } from 'vitest';
import { parse } from 'yaml';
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
  // The two days of the stops and of a refusal of our account; longer than the whole file takes.
  ['[2d]', '[30m]'],
] as const;

const ACCOUNT = 'offscreen-refused-account';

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
    [...PROGRAMS.map(uid), ...FAILURES.map(failureUid), ACCOUNT]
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
    [...PROGRAMS, ...FAILURES, ACCOUNT].map(() => 'ok'),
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

const MINUTE = 60;

interface Ended {
  requests?: {
    process: string;
    count: number;
    status: number;
    ago?: number;
    route?: string;
    outcome?: 'aborted';
  }[];
  passages?: {
    count: number;
    ago?: number;
    reason?: string;
    stepKind?: 'setup';
    mode?: 'live';
  }[];
  refusals?: {
    count: number;
    ago?: number;
    reason: 'key_rejected' | 'credit_short' | 'in_flight_budget';
  }[];
}

/** Notes what happened, `ago` seconds ago; a passage with no reason was published. */
async function happened({
  requests = [],
  passages = [],
  refusals = [],
}: Ended) {
  await run(
    process.execPath,
    [
      FAILURE_PROGRAM,
      JSON.stringify({
        endpoint: `http://127.0.0.1:${group.ports.otlp}`,
        requests: requests.map((each) => ({
          ago: 0,
          route: '/api/stories',
          outcome: 'completed',
          ...each,
        })),
        passages: passages.map((each) => ({
          ago: 0,
          stepKind: 'continuation',
          mode: 'scripted',
          outcome: each.reason === undefined ? 'published' : 'failed',
          ...each,
        })),
        refusals: refusals.map((each) => ({ ago: 0, ...each })),
      }),
    ],
    { timeout: 60_000 },
  );
}

/** The failures a rule counts, all that it counts them among, and whether it would alert. */
type Counted = readonly [failed: number, ended: number, alert: 0 | 1];

/** Asks the queries of the rules until both count and decide so, without waiting for an alert. */
const counted = (expected: Record<Failing, Counted>) =>
  within(async () => {
    const found = await Promise.all(
      FAILURES.map(async (failing) => {
        const { A, B, C } = await asked(failureUid(failing));
        return [failing, [...(A ?? []), ...(B ?? []), ...(C ?? [])]];
      }),
    );
    assert.deepEqual(Object.fromEntries(found), expected);
  });

const raisedFailures = async () =>
  (await evaluated())
    .flatMap((rule) => rule.alerts)
    .filter(({ state, labels }) => state === 'Alerting' && 'failing' in labels)
    .sort((a, b) =>
      (a.labels.failing ?? '').localeCompare(b.labels.failing ?? ''),
    );

// The cases below add to what the ones before them noted.
const longLived = randomUUID();
const young = randomUUID();

test('OBG-57 OBG-58 only failures of the window count: 2 passages and 4 requests raise no alert', async () => {
  const before = { process: longLived, ago: 12 * MINUTE };
  await happened({
    passages: [
      { count: 20, reason: 'model_failure', ago: 31 * MINUTE },
      { count: 1, reason: 'model_failure', ago: 28 * MINUTE },
      { count: 1, reason: 'deadline' },
      { count: 5, reason: 'cancelled' },
      { count: 5, reason: 'paused' },
      { count: 5, reason: 'model_failure', stepKind: 'setup' },
    ],
    requests: [
      // A process that counted before the window and since: only what it added counts.
      { ...before, status: 500, count: 40 },
      { ...before, status: 200, count: 100 },
      { process: longLived, status: 500, count: 42 },
      { process: longLived, status: 200, count: 100 },
      // One that ended before the window, one that ended within it, and one that just started.
      { process: randomUUID(), status: 500, count: 30, ago: 12 * MINUTE },
      { process: randomUUID(), status: 500, count: 1, ago: 8 * MINUTE },
      { process: young, status: 500, count: 1 },
      { process: young, status: 429, count: 5 },
      { process: young, status: 503, count: 5, outcome: 'aborted' },
      { process: young, status: 503, count: 5, route: '/healthz/ready' },
    ],
  });
  await counted({ passages: [2, 2, 0], requests: [4, 9, 0] });
});

test('OBG-57 OBG-58 3 passages just over a fifth and 5 requests just over 5% would raise an alert', async () => {
  await happened({
    passages: [{ count: 1, reason: 'invalid_proposal' }, { count: 11 }],
    requests: [
      { process: young, status: 500, count: 2 },
      { process: young, status: 200, count: 89 },
    ],
  });
  await counted({ passages: [3, 14, 1], requests: [5, 99, 1] });
});

test('OBG-57 OBG-58 a share of exactly a fifth or 5% raises no alert', async () => {
  await happened({
    passages: [{ count: 1 }],
    requests: [{ process: young, status: 200, count: 90 }],
  });
  await counted({ passages: [3, 15, 0], requests: [5, 100, 0] });
});

test('OBG-53 OBG-57 OBG-58 many failures raise one alert each, which ends when they have left the window', async () => {
  // How long the failures have until they are older than their window.
  const left = 30;
  await happened({
    passages: [{ count: 10, reason: 'work_limit', ago: 30 * MINUTE - left }],
    requests: [
      {
        process: randomUUID(),
        status: 502,
        count: 30,
        ago: 10 * MINUTE - left,
      },
    ],
  });
  const alerts = await within(async () => {
    const found = await raisedFailures();
    assert.deepEqual(
      found.map(({ labels }) => labels.failing),
      [...FAILURES],
    );
    return found;
  });
  const places = [
    ['Storyteller attempts ended per interval', 'outcome="failed"'],
    ['Records of failed requests', 'status >= 500'],
  ] as const;
  for (const [index, { annotations }] of alerts.entries()) {
    const [panel, query] = places[index] ?? ['', ''];
    assert.match(annotations.summary ?? '', /fail/);
    assert.match(annotations.since ?? '', /\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
    const where = annotations.where ?? '';
    assert.ok(where.includes(panel), where);
    assert.ok(where.includes(query), where);
  }
  await within(async () => {
    assert.deepEqual(await raisedFailures(), []);
  });
  await counted({ passages: [3, 15, 0], requests: [5, 100, 0] });
});

/** Asks the rule of the account until it counts this many passing refusals and decides so. */
const accountCounted = (passing: number, alert: 0 | 1) =>
  within(async () => {
    const { N, C } = await asked(ACCOUNT);
    assert.deepEqual([N, C], [[passing], [alert]]);
  });

const live = (ago: number) => ({ count: 1, mode: 'live' as const, ago });

// The test copy shortens the two days, so only the file itself shows that both have them.
test('OBG-59 OBG-60 a refused key or credit and a published passage are looked back for two days alike', () => {
  const { groups } = z
    .object({
      groups: z.array(
        z.object({
          rules: z.array(
            z.object({
              uid: z.string(),
              data: z.array(
                z.object({
                  refId: z.string(),
                  model: z.object({ expr: z.string().optional() }),
                }),
              ),
            }),
          ),
        }),
      ),
    })
    .parse(parse(readFileSync(join(ROOT, RULES), 'utf8')));
  const rule = groups
    .flatMap((each) => each.rules)
    .find((each) => each.uid === ACCOUNT);
  for (const refId of ['A', 'B']) {
    const query = rule?.data.find((each) => each.refId === refId);
    assert.ok(query?.model.expr?.includes('[2d]'), refId);
  }
});

test('OBG-59 OBG-60 one refused key or credit of the last two days would raise an alert, which only a published live passage ends', async () => {
  // Older than the two days, which this copy has as 30 minutes.
  await happened({
    refusals: [{ count: 1, reason: 'key_rejected', ago: 31 * MINUTE }],
  });
  await accountCounted(0, 0);
  await happened({
    refusals: [{ count: 1, reason: 'credit_short', ago: 28 * MINUTE }],
  });
  await accountCounted(0, 1);
  // Neither a passage of scripted replies nor a failed one shows that calls work.
  await happened({
    passages: [
      { count: 1, ago: 27 * MINUTE },
      { ...live(27 * MINUTE), reason: 'model_failure' },
    ],
  });
  await accountCounted(0, 1);
  await happened({ passages: [live(20 * MINUTE)] });
  await accountCounted(0, 0);
});

test('OBG-53 OBG-59 OBG-60 a rejected key raises one alert, which says since when, what to do and where to look, and ends with a published passage', async () => {
  const refused = async () =>
    (await evaluated())
      .flatMap((rule) => rule.alerts)
      .filter(
        ({ state, labels }) => state === 'Alerting' && 'refused' in labels,
      );
  await happened({
    refusals: [
      { count: 3, reason: 'key_rejected', ago: 5 * MINUTE },
      { count: 1, reason: 'credit_short', ago: 10 },
    ],
  });
  const [alert] = await within(async () => {
    const found = await refused();
    assert.equal(found.length, 1);
    // The time shown is that of the later of the two, not of any before it.
    const shown = /(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/.exec(
      found[0]?.annotations.since ?? '',
    );
    const age =
      Date.now() - Date.parse(`${shown?.[1] ?? ''}T${shown?.[2] ?? ''}Z`);
    assert.ok(age < 2 * MINUTE * 1000, found[0]?.annotations.since);
    return found;
  });
  const { summary = '', since = '', where = '' } = alert?.annotations ?? {};
  assert.match(summary, /check the key.*credit at OpenRouter/i);
  assert.match(summary, /401.*402/);
  assert.match(since, /^Last refusal: /);
  assert.ok(
    where.includes(
      'Recent failed Storyteller attempts, failed Activities and refused model calls',
    ),
    where,
  );
  assert.ok(
    where.includes(
      '{service_name="game-worker"} |= "model call refused for the supplier account"',
    ),
    where,
  );
  assert.deepEqual(
    (await evaluated()).map(({ health }) => health),
    Array.from({ length: 5 }, () => 'ok'),
  );
  await happened({ passages: [live(0)] });
  await within(async () => {
    assert.deepEqual(await refused(), []);
  });
});

test('OBG-59 OBG-60 2 refusals for requests in flight raise no alert and 3 within 10 minutes do, whatever is published', async () => {
  const reason = 'in_flight_budget';
  await happened({
    refusals: [
      { count: 3, reason, ago: 11 * MINUTE },
      { count: 2, reason, ago: 9 * MINUTE },
    ],
  });
  await accountCounted(2, 0);
  await happened({ refusals: [{ count: 1, reason, ago: 30 }] });
  await accountCounted(3, 1);
  const { B: before } = await asked(ACCOUNT);
  await happened({ passages: [live(0)] });
  await within(async () => {
    const { B } = await asked(ACCOUNT);
    assert.ok((B?.[0] ?? 0) > (before?.[0] ?? 0), 'the passage is not in yet');
  });
  await accountCounted(3, 1);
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
    [ACCOUNT, 'OpenRouter refuses our account'],
    [uid('api'), 'The API reports nothing'],
    [uid('worker'), 'Changed in the checkout'],
  ]);
});

test.todo(
  'OBG-55 a silent Web raises one alert, and one stopped on purpose raises none',
);
