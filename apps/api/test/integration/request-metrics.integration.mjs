import assert from 'node:assert/strict';
import { test } from 'node:test';
import { metrics } from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import { createAuthnServices } from '@offscreen/authn';
import { createLogger } from '@offscreen/observability';
import { createApp } from '../../dist/src/app.js';
import { inMemory } from '../fixtures/in-memory.mjs';

class CollectingReader extends MetricReader {
  async onForceFlush() {
    void 0;
  }
  async onShutdown() {
    void 0;
  }
}

/** A fresh global meter provider; returns a function that reads what was recorded. */
function recording() {
  const reader = new CollectingReader();
  metrics.disable();
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  return async () => {
    const { resourceMetrics } = await reader.collect();
    return resourceMetrics.scopeMetrics.flatMap(({ scope, metrics: list }) =>
      list.map((metric) => ({ scope: scope.name, ...metric })),
    );
  };
}

const silent = createLogger(
  { serviceName: 'game-api', level: 'silent' },
  {
    write: () => {
      void 0;
    },
  },
);

for (const [name, logger] of [
  ['without a logger', undefined],
  ['with logging silenced', silent],
]) {
  test(`API-49 the application records its requests ${name}`, async () => {
    const collect = recording();
    const database = {
      close: async () => {
        void 0;
      },
      db: {},
      checkConnection: async () => {
        void 0;
      },
    };
    const origin = 'http://localhost:3000';
    const { auth, sessions } = createAuthnServices(database.db, {
      origin,
      secret: 'request-metrics-placeholder-secret-1234',
      githubClientId: 'test',
      githubClientSecret: 'test',
    });
    const app = await createApp(database, { auth, sessions }, origin, {
      logger,
    });
    const { fetch, url } = await inMemory(app);
    await fetch(`${url}/healthz/live`);
    await fetch(`${url}/api/nothing-here`);
    // Refused by middleware before any Nest handler.
    await fetch(`${url}/api/anything`, {
      method: 'POST',
      headers: { origin: 'http://evil.example' },
    });
    await app.close();
    const [{ dataPoints }] = await collect();
    assert.deepEqual(
      dataPoints
        .map(({ attributes: a, value }) => [
          a['http.request.method'],
          a['http.response.status_code'],
          value.count,
        ])
        .sort(),
      [
        ['GET', 200, 1],
        ['GET', 404, 1],
        ['POST', 403, 1],
      ],
    );
  });
}
