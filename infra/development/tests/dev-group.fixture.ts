// A disposable development Grafana group, the applications that send to it, and what its backends
// answer through Grafana.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';
import { z } from 'zod';
import { waitUntilReady } from '../observability-group.ts';
import { freePort } from './free-port.ts';
import { DisposableGroup, ROOT, run } from './disposable-group.fixture.ts';

const PRODUCER = fileURLToPath(
  new URL('dev-group-producer.ts', import.meta.url),
);

const SOURCE = 'infra/platform/observability';

export const DASHBOARDS = `${SOURCE}/dashboards/shared`;

export const CREDENTIALS = '.env.observability.grafana';

const Stream = z.object({
  stream: z.record(z.string(), z.string()),
  values: z.array(z.array(z.unknown())),
});

const Logs = z.object({ data: z.object({ result: z.array(Stream) }) });

const Series = z.object({
  data: z.object({
    result: z.array(
      z.object({
        metric: z.record(z.string(), z.string()),
        value: z.tuple([z.number(), z.string()]),
      }),
    ),
  }),
});

const Traces = z.object({ traces: z.array(z.unknown()).default([]) });

/** A dashboard's file: a resource of Grafana's API, with its panels under their keys. */
const Dashboard = z.object({
  metadata: z.object({ name: z.string() }),
  spec: z.object({
    title: z.string(),
    elements: z.record(
      z.string(),
      z.object({
        spec: z.object({
          title: z.string(),
          data: z.object({
            spec: z.object({
              queries: z.array(
                z.object({
                  spec: z.object({
                    query: z.object({
                      datasource: z.object({ name: z.string() }),
                      spec: z.object({
                        expr: z.string(),
                        legendFormat: z.string().optional(),
                      }),
                    }),
                  }),
                }),
              ),
            }),
          }),
        }),
      }),
    ),
  }),
});

/** One query of a panel, and the `uid` of the data source it asks. */
interface Target {
  readonly expr: string;
  readonly legendFormat?: string | undefined;
  readonly datasource: { readonly uid: string };
}

const Answer = z.object({
  results: z.object({
    A: z.object({
      error: z.string().optional(),
      frames: z.array(
        z.object({
          schema: z.object({
            fields: z.array(
              z.object({
                labels: z.record(z.string(), z.string()).optional(),
              }),
            ),
          }),
          data: z.object({ values: z.array(z.array(z.unknown())) }),
        }),
      ),
    }),
  }),
});

/** A dashboard as its file in the checkout has it: its panels with their queries. */
export function readDashboard(file: string) {
  const { metadata, spec } = Dashboard.parse(
    JSON.parse(readFileSync(join(ROOT, DASHBOARDS, file), 'utf8')),
  );
  return {
    title: spec.title,
    uid: metadata.name,
    panels: Object.values(spec.elements).map(({ spec: panel }) => ({
      title: panel.title,
      targets: panel.data.spec.queries.map(({ spec: { query } }): Target => ({
        expr: query.spec.expr,
        legendFormat: query.spec.legendFormat,
        datasource: { uid: query.datasource.name },
      })),
    })),
  };
}

/** Asks again until `check` passes, and gives what it found. */
export const eventually = <T>(check: () => Promise<T>): Promise<T> =>
  vi.waitFor(check, { timeout: 60_000, interval: 500 });

/** Panel queries use Grafana's macros and variables, which its query API does not expand. */
const interpolate = (query: string): string =>
  query
    .replaceAll(/\$__(?:rate_interval|auto|interval)/g, '2m')
    .replaceAll(/\$\{\w+:regex\}/g, '.+');

export class DevGroup {
  readonly files: DisposableGroup;
  readonly ports: { readonly otlp: string; readonly grafana: string };
  private readonly password: string;

  private constructor(ports: DevGroup['ports']) {
    this.ports = ports;
    this.password = randomBytes(18).toString('base64url');
    this.files = new DisposableGroup({
      name: 'obs-spec',
      composeFile: 'compose.observability.yaml',
      folders: [`${SOURCE}/dev`, DASHBOARDS],
      ports: { OTLP_PORT: ports.otlp, GRAFANA_PORT: ports.grafana },
      files: {
        [CREDENTIALS]: `GF_SECURITY_ADMIN_USER=admin\nGF_SECURITY_ADMIN_PASSWORD=${this.password}\n`,
      },
    });
    // A rate needs two scrapes: every second here, so that a test need not wait half a minute.
    const prometheus = `${SOURCE}/dev/prometheus.yaml`;
    this.files.write(
      prometheus,
      readFileSync(join(ROOT, prometheus), 'utf8').replace(
        'scrape_interval: 15s',
        'scrape_interval: 1s',
      ),
    );
  }

  /** A copy of the group that is not started yet. */
  static async create(): Promise<DevGroup> {
    const [otlp, grafana] = await Promise.all([freePort(), freePort()]);
    return new DevGroup({ otlp, grafana });
  }

  async start(): Promise<void> {
    await this.files.up();
    await this.ready();
  }

  ready(): Promise<void> {
    return waitUntilReady({
      port: this.ports.grafana,
      password: this.password,
      timeoutMs: 180_000,
    });
  }

  /** Runs an application that sends its signals and ends; its records carry the marker returned. */
  async produce(
    service: string,
    { deployment = 'development' } = {},
  ): Promise<string> {
    const marker = randomUUID();
    const endpoint = `http://127.0.0.1:${this.ports.otlp}`;
    await run(
      process.execPath,
      [PRODUCER, JSON.stringify({ endpoint, service, deployment, marker })],
      { timeout: 60_000 },
    );
    return marker;
  }

  async grafana(
    path: string,
    { body, auth = true }: { body?: unknown; auth?: boolean } = {},
  ): Promise<{ status: number; text: string }> {
    const login = Buffer.from(`admin:${this.password}`).toString('base64');
    const response = await fetch(
      `http://127.0.0.1:${this.ports.grafana}${path}`,
      {
        headers: {
          ...(auth && { authorization: `Basic ${login}` }),
          'content-type': 'application/json',
        },
        ...(body !== undefined && {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      },
    );
    return { status: response.status, text: await response.text() };
  }

  /** What Grafana or, through a data source, a backend answers; anything but 200 fails. */
  async read(path: string, source?: string): Promise<string> {
    const { status, text } = await this.grafana(
      source === undefined
        ? path
        : `/api/datasources/proxy/uid/${source}${path}`,
    );
    assert.equal(status, 200, `${path}: ${text}`);
    return text;
  }

  async metrics(expression: string) {
    const query = new URLSearchParams({ query: expression });
    const text = await this.read(
      `/api/v1/query?${String(query)}`,
      'offscreen-metrics',
    );
    return Series.parse(JSON.parse(text)).data.result;
  }

  async logs(expression: string) {
    const query = new URLSearchParams({
      query: expression,
      limit: '500',
      start: `${String(Date.now() - 3_600_000)}000000`,
    });
    const text = await this.read(
      `/loki/api/v1/query_range?${String(query)}`,
      'offscreen-logs',
    );
    return Logs.parse(JSON.parse(text)).data.result;
  }

  async traces(expression: string): Promise<unknown[]> {
    const query = new URLSearchParams({ q: expression });
    const text = await this.read(
      `/api/search?${String(query)}`,
      'offscreen-traces',
    );
    return Traces.parse(JSON.parse(text)).traces;
  }

  /** The metadata of the first stream that the query finds, once there is one. */
  arrived(expression: string): Promise<Record<string, string>> {
    return eventually(async () => {
      const [first] = await this.logs(expression);
      assert.ok(first, `nothing arrived for ${expression}`);
      return first.stream;
    });
  }

  /** The series of a metric, once there are any. */
  measured(expression: string) {
    return eventually(async () => {
      const series = await this.metrics(expression);
      assert.ok(series.length > 0, `no series for ${expression}`);
      return series;
    });
  }

  /** The labels of every series with a value that Grafana draws for one query of a panel. */
  async drawn(
    { expr, datasource }: Target,
    { from = 'now-10m', to = 'now' } = {},
  ): Promise<Record<string, string>[]> {
    const { status, text } = await this.grafana('/api/ds/query', {
      body: {
        from,
        to,
        queries: [
          {
            refId: 'A',
            datasource: { uid: datasource.uid },
            expr: interpolate(expr),
            queryType: 'range',
            intervalMs: 1000,
            maxLines: 10,
          },
        ],
      },
    });
    assert.equal(status, 200, `${expr}: ${text}`);
    const { error, frames } = Answer.parse(JSON.parse(text)).results.A;
    assert.equal(error, undefined, expr);
    return frames
      .filter(({ data }) =>
        (data.values[1] ?? []).some((value) => value !== null),
      )
      .map(({ schema }) => schema.fields[1]?.labels ?? {});
  }
}
