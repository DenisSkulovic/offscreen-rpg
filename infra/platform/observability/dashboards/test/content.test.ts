// Specification tests of the dashboards (../REQUIREMENTS.md) that need no running group. What needs one
// is in infra/development/tests/dev-group.integration.ts.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { describe, it } from 'vitest';
import { z } from 'zod';
import { DASHBOARDS, render } from '../src/dashboards.ts';

const SHARED = new URL('../shared/', import.meta.url);
const GROUP = new URL('../../dev/', import.meta.url);

/** The names of the metrics that the Collector lets in, read from the three lists of its file. */
function letIn(collector: string): Set<string> {
  const names = new Set<string>();
  for (const [, list = ''] of collector.matchAll(
    /not IsMatch\(metric\.name, "\^\((.+)\)\$"\)/g,
  )) {
    // A choice in brackets, such as `a[.](b|c)`, stands for one name with each of its parts.
    for (const [, name = '', parts] of list
      .replaceAll('[.]', '.')
      .matchAll(/([\w.]+)(?:\(([^)]+)\))?(?:\||$)/g)) {
      for (const part of parts?.split('|') ?? ['']) {
        names.add(name + part);
      }
    }
  }
  return names;
}

/** What the tests read of a dashboard's file. */
const Resource = z.object({
  metadata: z.object({ name: z.string() }),
  spec: z.object({
    tags: z.array(z.string()),
    timeSettings: z.unknown(),
    annotations: z.array(
      z.object({
        spec: z.object({
          name: z.string(),
          enable: z.boolean(),
          query: z.object({
            group: z.string(),
            spec: z.object({ expr: z.string() }),
          }),
        }),
      }),
    ),
    variables: z.array(z.object({ spec: z.object({ name: z.string() }) })),
    links: z.array(
      z.object({
        type: z.string(),
        url: z.string().optional(),
        tags: z.array(z.string()),
        keepTime: z.boolean(),
        includeVars: z.boolean(),
      }),
    ),
    elements: z.record(
      z.string(),
      z.object({
        spec: z.object({
          title: z.string(),
          links: z.array(z.object({ url: z.string() })).optional(),
          data: z.object({
            spec: z.object({
              queries: z.array(
                z.object({
                  spec: z.object({
                    query: z.object({
                      spec: z.object({ expr: z.string().optional() }),
                    }),
                  }),
                }),
              ),
            }),
          }),
          vizConfig: z.object({
            group: z.string(),
            spec: z.object({
              fieldConfig: z.object({
                defaults: z.object({
                  links: z.array(z.object({ url: z.string() })).optional(),
                  unit: z.string().optional(),
                  color: z.object({ fixedColor: z.string() }).optional(),
                }),
              }),
              options: z
                .object({
                  stateFilter: z.object({ firing: z.boolean() }).optional(),
                })
                .optional(),
            }),
          }),
        }),
      }),
    ),
    layout: z.object({
      spec: z.object({
        rows: z.array(
          z.object({
            spec: z.object({
              title: z.string().optional(),
              layout: z.object({
                spec: z.object({
                  items: z.array(
                    z.object({
                      spec: z.object({
                        element: z.object({ name: z.string() }),
                      }),
                    }),
                  ),
                }),
              }),
            }),
          }),
        ),
      }),
    }),
  }),
});

/** The level of each dashboard (GRF-1). */
const LEVEL: Readonly<Record<string, string>> = {
  home: 'start',
  api: 'service',
  web: 'service',
  worker: 'service',
  storyteller: 'service',
  dependencies: 'cause',
  runtime: 'cause',
  telemetry: 'cause',
};

/** The order in which a dashboard offers its variables. */
const VARIABLES = ['job', 'role', 'instance'];

const generated = async (name: string) => {
  const dashboard = DASHBOARDS.find((each) => each.name === name);
  assert.ok(dashboard, `no dashboard "${name}"`);
  return Resource.parse(JSON.parse(await render(dashboard))).spec;
};

describe('the dashboards', () => {
  it('GRF-1 the dashboards are the eight of the three levels, and no other', () => {
    assert.deepEqual(
      DASHBOARDS.map(({ name }) => name).sort(),
      Object.keys(LEVEL).sort(),
    );
    assert.equal(DASHBOARDS.length, 8);
  });
  it.todo(
    'GRF-3 from the dashboard of a service a link opens Dependencies and Node runtime for that service',
  );
  it.todo(
    'GRF-17 the Dependencies dashboard shows the share of failed PostgreSQL queries',
  );
  it.todo(
    'GRF-19 the Node runtime dashboard shows the time spent in garbage collection',
  );
  it.todo('GRF-24 every panel has a description and a unit');
  it.todo('GRF-29 a mark of a start carries the version of the process');

  it.each(Object.keys(LEVEL))(
    'GRF-29 the dashboard marks the start of every process: %s',
    async (name) => {
      const { annotations } = await generated(name);
      const [starts, ...rest] = annotations;
      assert.deepEqual(rest, []);
      assert.equal(starts?.spec.name, 'Process starts');
      assert.equal(starts.spec.enable, true);
      assert.equal(starts.spec.query.group, 'prometheus');
      // A process is new where it reports and did not report one step before.
      assert.match(
        starts.spec.query.spec.expr,
        /^(\S+) unless \1 offset \$__interval$/,
      );
    },
  );

  it.each([
    ['api', 'game-api'],
    ['web', 'game-web'],
    ['worker', 'game-worker'],
    ['storyteller', 'game-worker'],
  ])(
    'GRF-4 every curve of durations or failures links to the traces of the service, in the same time range: %s',
    async (name, service) => {
      const { elements } = await generated(name);
      // A curve of durations is drawn in seconds, one of failures in red.
      const curves = Object.values(elements).filter(({ spec }) => {
        const { unit, color } = spec.vizConfig.spec.fieldConfig.defaults;
        return (
          spec.vizConfig.group === 'timeseries' &&
          (unit === 's' || color?.fixedColor === 'red')
        );
      });
      assert.ok(curves.length >= 2, name);
      for (const { spec } of curves) {
        const [link, ...rest] = spec.links ?? [];
        assert.deepEqual(rest, [], spec.title);
        assert.ok(link, spec.title);
        const address = new URL(link.url, 'http://grafana');
        assert.equal(address.pathname, '/explore');
        const panes = address.searchParams.get('panes') ?? '';
        assert.ok(panes.includes('offscreen-traces'), panes);
        assert.ok(
          panes.includes(`resource.service.name=\\"${service}\\"`),
          panes,
        );
        assert.ok(panes.includes('"from":"${__from}","to":"${__to}"'), panes);
        // Grafana fills in a variable only where the address holds it unencoded.
        assert.ok(link.url.includes('${__from}'), link.url);
      }
    },
  );
  it.todo(
    'GRF-30 every dashboard offers the environment, service and instance that apply, and its queries filter by them',
  );
  it.todo('GRF-33 the title and the folder say Storyhand');

  it('GRF-28 every metric that may be sent is drawn, read by an alert rule or listed with its reason', async () => {
    const [requirements, collector, rules, ...files] = await Promise.all([
      readFile(new URL('../REQUIREMENTS.md', import.meta.url), 'utf8'),
      readFile(new URL('collector.yaml', GROUP), 'utf8'),
      readFile(new URL('provisioning/alerting/rules.yaml', GROUP), 'utf8'),
      ...DASHBOARDS.map(render),
    ]);
    // Only a query reads a metric: a name in a description draws nothing.
    const queries = [
      rules,
      ...files.flatMap((file) =>
        [...file.matchAll(/"expr": ("(?:[^"\\]|\\.)*")/g)].map(([, expr]) =>
          z.string().parse(JSON.parse(expr ?? '""')),
        ),
      ),
    ].join('\n');
    // The lines of the table under GRF-28: a metric and the reason why it is kept.
    const kept = new Set(
      [...requirements.matchAll(/^\| `([\w.]+)` \| \S.+ \|$/gm)].map(
        ([, name]) => name,
      ),
    );
    assert.equal(collector.match(/not IsMatch\(metric\.name/g)?.length, 3);
    const sent = letIn(collector);
    assert.ok(sent.has('offscreen.cache.load.duration'));
    assert.ok(sent.has('http.server.request.duration'));
    for (const name of sent) {
      // The name as Prometheus holds it: with its unit, and the parts of a histogram.
      const stored = new RegExp(
        `(?<![a-z_])${name.replaceAll('.', '_')}(?:_seconds|_ratio|_bytes|_total)?(?:_bucket|_count|_sum)?(?![a-z_])`,
      );
      const seen = stored.test(queries);
      assert.equal(
        seen,
        !kept.has(name),
        `${name} is ${seen ? 'drawn, and listed as not drawn' : 'neither drawn nor listed with a reason'}`,
      );
    }
    assert.deepEqual(
      [...kept].filter((name) => name !== undefined && !sent.has(name)),
      [],
    );
  });

  it('GRF-17 GRF-18 the Dependencies dashboard shows which dependency fails, each by program, each by outcome and operation, and each cache', async () => {
    const calls = (of: string, one: string, what = `${one}s`) => [
      of,
      `${of} ${what} by outcome`,
      `${of} failed ${what}`,
      `${of} ${one} duration`,
      `${of} ${what} by operation`,
    ];
    assert.deepEqual(await rows('dependencies'), [
      [
        undefined,
        'Redis failed commands now',
        'Object storage failed calls now',
        'Temporal failed starts now',
        'Stripe failed calls now',
        'Model supplier failed calls now',
      ],
      ['By program', 'Calls by dependency and program'],
      ['PostgreSQL', 'PostgreSQL queries', 'PostgreSQL query duration'],
      calls('Redis', 'command'),
      calls('Object storage', 'call'),
      calls('Temporal', 'start'),
      calls('Stripe', 'call'),
      calls('Model supplier', 'call'),
      [
        'Caches',
        'Cache requests answered from the cache',
        'Cache load duration',
        'Cache entries pushed out',
        'Caches by name and program',
      ],
    ]);
  });

  it.each(['Work by role and source', 'Work by activity'])(
    'GRF-11 GRF-12 the units given up and never started are counted, not taken as a rate, which misses the first of a process: %s',
    async (title) => {
      const { elements } = await generated('worker');
      const panel = Object.values(elements).find(
        ({ spec }) => spec.title === title,
      );
      assert.ok(panel);
      const rare = panel.spec.data.spec.queries
        .map(({ spec }) => spec.query.spec.expr ?? '')
        .filter(
          (expr) =>
            expr.includes('offscreen_worker_outcome="dead_lettered"') ||
            expr.includes('unit_unstarted_total'),
        );
      assert.equal(rare.length, 2);
      for (const expr of rare) {
        assert.doesNotMatch(expr, /rate\(/);
        assert.match(expr, /last_over_time\(.+ offset /);
      }
    },
  );

  /** The rows of a dashboard: the title of each, then the titles of its panels. */
  const rows = async (name: string) => {
    const { elements, layout } = await generated(name);
    return layout.spec.rows.map(({ spec }) => [
      spec.title,
      ...spec.layout.spec.items.map(
        ({ spec: item }) => elements[item.element.name]?.spec.title,
      ),
    ]);
  };

  /** What the API and Web show alike of their requests. */
  const requests = [
    [
      undefined,
      'Requests now',
      'Failed requests now',
      'Aborted requests now',
      'Request duration now',
    ],
    ['Over time', 'Requests', 'Failed requests', 'Request duration'],
    ['By method and route', 'Requests by method and route'],
  ];

  it('GRF-7 GRF-10 GRF-35 the API dashboard shows its event streams, requests, the share that failed, aborted requests and duration, in total and by method and route, and the records of failures', async () => {
    assert.deepEqual(await rows('api'), [
      ...requests,
      ['Event streams', 'Open event streams', 'Ended event streams'],
      ['Failures', 'Records of failed requests'],
    ]);
  });

  it('GRF-8 GRF-9 GRF-10 the Web dashboard shows the same of its requests, the Core Web Vitals in total and by route, and the records of failures', async () => {
    assert.deepEqual(await rows('web'), [
      ...requests,
      [
        'Browsers',
        'Largest contentful paint',
        'Interaction to next paint',
        'Cumulative layout shift',
        'Web Vitals by route',
      ],
      ['Failures', 'Records of failed requests and browser errors'],
    ]);
  });

  it('GRF-11 GRF-12 GRF-13 the Worker dashboard shows its units now and over time, its capacity and sources, and its work by role and source, by activity and at a stop', async () => {
    assert.deepEqual(await rows('worker'), [
      [
        undefined,
        'Units now',
        'Failed units now',
        'Unit duration now',
        'Work in hand now',
      ],
      ['Over time', 'Units by outcome', 'Failed units', 'Unit duration'],
      [
        'Capacity',
        'Work in hand against the limit',
        'Wait before starting',
        'Units never started',
      ],
      ['Sources', 'Source connected'],
      ['By role and source', 'Work by role and source'],
      ['By activity', 'Work by activity'],
      ['Stopping', 'Stops by role and source'],
      ['Failures', 'Recent failed Activities and refused model calls'],
    ]);
  });

  it('GRF-13 the work by activity is a table of metrics, not a count of log records', async () => {
    const { elements } = await generated('worker');
    const byActivity = Object.values(elements).find(
      ({ spec }) => spec.title === 'Work by activity',
    );
    assert.equal(byActivity?.spec.vizConfig.group, 'table');
  });

  it('GRF-16 the Storyteller dashboard lists the failed attempts as log records, which carry the link to their trace', async () => {
    const { elements } = await generated('storyteller');
    const lists = Object.values(elements).filter(
      ({ spec }) => spec.vizConfig.group === 'logs',
    );
    assert.deepEqual(
      lists.map(({ spec }) => spec.title),
      ['Recent failed attempts'],
    );
    const [query] = lists[0]?.spec.data.spec.queries ?? [];
    const expr = query?.spec.query.spec.expr ?? '';
    assert.match(expr, /\|= "story attempt ended"/);
    assert.match(expr, /\| outcome="failed"/);
    assert.match(expr, /\| service_instance_id=~"\$\{instance:regex\}"/);
  });

  it('GRF-17 a run that was never sent is no call to the model supplier', async () => {
    const { elements } = await generated('dependencies');
    const queries = Object.values(elements)
      .filter(({ spec }) => spec.title.startsWith('Model supplier'))
      .flatMap(({ spec }) => spec.data.spec.queries)
      .map(({ spec }) => spec.query.spec.expr ?? '');
    assert.equal(queries.length > 5, true);
    for (const expr of queries) {
      assert.match(expr, /offscreen_model_call_dispatch="sent"/);
    }
  });

  it.each(['api', 'web'])(
    'GRF-10 the records of failures are a list of log records: %s',
    async (name) => {
      const { elements } = await generated(name);
      const lists = Object.values(elements).filter(
        ({ spec }) => spec.vizConfig.group === 'logs',
      );
      assert.equal(lists.length, 1);
    },
  );

  it('GRF-34 the Worker dashboard lists the records of calls refused for our own account, with their reason', async () => {
    const dashboard = DASHBOARDS.find(({ name }) => name === 'worker');
    assert.ok(dashboard, 'no dashboard "worker"');
    const text = await render(dashboard);
    assert.match(
      text,
      /model call refused for the supplier account.*\{\{\.reason\}\}/,
    );
    assert.match(text, /failed Activities and refused model calls/);
  });

  it('GRF-3 the row of a service on Home opens the dashboard of that service', async () => {
    const { elements, layout } = await generated('home');
    const opened = layout.spec.rows
      .filter(({ spec }) => spec.title !== undefined)
      .map(({ spec }) => {
        const [first] = spec.layout.spec.items;
        const links =
          elements[first?.spec.element.name ?? '']?.spec.vizConfig.spec
            .fieldConfig.defaults.links ?? [];
        return [spec.title, links[0]?.url.split('?')[0]];
      });
    assert.deepEqual(opened, [
      ['API', '/d/offscreen-api'],
      ['Web', '/d/offscreen-web'],
      ['Worker', '/d/offscreen-worker'],
      ['Storyteller', '/d/offscreen-storyteller'],
    ]);
  });

  it('GRF-5 Home shows one row for each of the API, Web, the Worker and the Storyteller: rate, share of failures, duration, last report', async () => {
    const { elements, layout } = await generated('home');
    const rows = layout.spec.rows
      .filter(({ spec }) => spec.title !== undefined)
      .map(({ spec }) => [
        spec.title,
        ...spec.layout.spec.items.map(
          ({ spec: item }) => elements[item.element.name]?.spec.title,
        ),
      ]);
    assert.deepEqual(rows, [
      [
        'API',
        'API requests',
        'API failed requests',
        'API request duration',
        'API last report',
      ],
      [
        'Web',
        'Web requests',
        'Web failed requests',
        'Web request duration',
        'Web last report',
      ],
      [
        'Worker',
        'Worker units',
        'Worker failed units',
        'Worker unit duration',
        'Worker last report',
      ],
      [
        'Storyteller',
        'Storyteller attempts',
        'Storyteller failed attempts',
        'Storyteller attempt duration',
        'Storyteller last report',
      ],
    ]);
  });

  it('GRF-14 GRF-15 GRF-16 the Storyteller dashboard shows its attempts and its model calls now and over time, their tokens and cost, and the records of failed attempts', async () => {
    assert.deepEqual(await rows('storyteller'), [
      [
        undefined,
        'Attempts now',
        'Failed attempts now',
        'Attempt duration now',
        'Known cost now',
      ],
      [
        'Attempts',
        'Attempts by outcome and reason',
        'Failed attempts',
        'Attempt duration',
        'Attempts by kind and mode',
      ],
      [
        'Model calls',
        'Model calls by outcome',
        'Failed model calls',
        'Model call duration',
        'Model calls by model',
      ],
      ['Tokens and cost', 'Tokens in and out', 'Known cost'],
      ['Failures', 'Recent failed attempts'],
    ]);
  });

  it('GRF-6 Home lists the alerts that fire', async () => {
    const { elements } = await generated('home');
    const lists = Object.values(elements).filter(
      ({ spec }) => spec.vizConfig.group === 'alertlist',
    );
    assert.equal(lists.length, 1);
    assert.equal(
      lists[0]?.spec.vizConfig.spec.options?.stateFilter?.firing,
      true,
    );
  });

  it.each(Object.entries(LEVEL))(
    'GRF-2 the dashboard links to Home and to the dashboards of each level from its own down, keeping time and variables: %s',
    async (name, level) => {
      const { links } = await generated(name);
      const kept = { keepTime: true, includeVars: true };
      const listed = level === 'cause' ? ['cause'] : ['service', 'cause'];
      assert.deepEqual(links, [
        { type: 'link', url: '/d/offscreen-home', tags: [], ...kept },
        ...listed.map((each) => ({
          type: 'dashboards',
          tags: ['offscreen', each],
          ...kept,
        })),
      ]);
    },
  );

  it.each(Object.entries(LEVEL))(
    'GRF-25 the dashboard has the same time range, refresh, tags of its level and order of variables: %s',
    async (name, level) => {
      const { tags, timeSettings, variables } = await generated(name);
      assert.deepEqual(tags, ['offscreen', level]);
      assert.deepEqual(
        timeSettings,
        (await generated('telemetry')).timeSettings,
      );
      const names = variables.map(({ spec }) => spec.name);
      assert.deepEqual(
        names,
        VARIABLES.filter((each) => names.includes(each)),
      );
    },
  );

  it.each(DASHBOARDS)(
    'GRF-27 the committed file is what the source generates: $name',
    async (dashboard) => {
      const committed = await readFile(
        new URL(`${dashboard.name}.json`, SHARED),
        'utf8',
      );
      assert.equal(committed, await render(dashboard));
    },
  );

  it('GRF-27 no file is committed without its source', async () => {
    assert.deepEqual(
      (await readdir(SHARED)).sort(),
      DASHBOARDS.map(({ name }) => `${name}.json`).sort(),
    );
  });

  it('GRF-26 every uid is offscreen-<name>, and no two are equal', async () => {
    const uids = await Promise.all(
      DASHBOARDS.map(async (dashboard) => {
        const { metadata } = Resource.parse(
          JSON.parse(await render(dashboard)),
        );
        assert.equal(metadata.name, `offscreen-${dashboard.name}`);
        return metadata.name;
      }),
    );
    assert.equal(new Set(uids).size, uids.length);
  });
});
