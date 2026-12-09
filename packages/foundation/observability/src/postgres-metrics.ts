import { ProxyTracerProvider } from '@opentelemetry/api';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import {
  AggregationType,
  createAllowListAttributesProcessor,
  type ViewOptions,
} from '@opentelemetry/sdk-metrics';

const METER = '@opentelemetry/instrumentation-pg';

/** The instrumentation's own pool metrics. `pool-metrics.ts` reports the pools. */
const DROPPED = [
  'db.client.connection.count',
  'db.client.connection.max',
  'db.client.connection.pending_requests',
];

/**
 * How long `pg` queries take, from the maintained instrumentation, as one histogram with the
 * database system as its only attribute. It cannot say whether a query failed: this version
 * records a failed statement of a transaction like a successful one, so `error.type` is removed.
 */
export function postgresMetrics() {
  const instrumentation = new PgInstrumentation({
    enhancedDatabaseReporting: false,
    addSqlCommenterCommentToQueries: false,
    enableTraceContextPropagation: false,
    ignoreConnectSpans: true,
  });
  const views: ViewOptions[] = [
    {
      meterName: METER,
      instrumentName: 'db.client.operation.duration',
      attributesProcessors: [
        createAllowListAttributesProcessor(['db.system.name']),
      ],
    },
    ...DROPPED.map((instrumentName) => ({
      meterName: METER,
      instrumentName,
      aggregation: { type: AggregationType.DROP } as const,
    })),
  ];
  return {
    instrumentation,
    views,
    /**
     * Its spans would carry query text. A provider with nothing behind it makes spans that
     * record nothing. Call after `sdk.start()`, which hands every instrumentation the global one.
     */
    withoutSpans(): void {
      instrumentation.setTracerProvider(new ProxyTracerProvider());
    },
  };
}
