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
  results: z.object({
    C: z.object({
      frames: z.array(
        z.object({ data: z.object({ values: z.array(z.array(z.number())) }) }),
      ),
    }),
  }),
});

/** What a rule decides now: 1 for a program that it would alert about, 0 for one it saw and would not. */
async function decided(program: Program): Promise<number[]> {
  const rule = (await rules()).find((each) => each.uid === uid(program));
  assert.ok(rule, `Grafana has no rule for a silent ${program}`);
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
  return Answer.parse(JSON.parse(text)).results.C.frames.flatMap(
    ({ data }) => data.values.at(-1) ?? [],
  );
}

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
    PROGRAMS.map((program) => [uid(program), 'file']).sort(),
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
    PROGRAMS.map(() => 'ok'),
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
    [uid('api'), 'The API reports nothing'],
    [uid('worker'), 'Changed in the checkout'],
  ]);
});

test.todo(
  'OBG-55 a silent Web raises one alert, and one stopped on purpose raises none',
);
