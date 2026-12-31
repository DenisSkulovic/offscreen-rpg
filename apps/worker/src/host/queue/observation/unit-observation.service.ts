// What the Worker records about every unit, whatever its source, and about the source itself
// (WRK-13, WRK-37, WRK-39, WRK-40, WRK-42). Created after telemetry has started, so the meter and
// tracer are the exporting ones.
import {
  context,
  metrics,
  SpanKind,
  SpanStatusCode,
  trace,
  type Attributes,
  type Span,
} from '@opentelemetry/api';
import type { Logger } from '@offscreen/observability';
import { toUnitLogRecord } from './unit-record.mapper.js';
import {
  DURATION_BUCKETS,
  WORKER_SCOPE,
  type SourceIdentity,
  type SourceProbe,
  type Unit,
  type UnitIdentity,
  type UnitOutcome,
  type UnitRecord,
} from './unit.types.js';

export class UnitObservationService {
  private readonly meter = metrics.getMeter(WORKER_SCOPE);
  private readonly tracer = trace.getTracer(WORKER_SCOPE);
  private readonly duration = this.meter.createHistogram(
    'messaging.process.duration',
    {
      unit: 's',
      description: 'How long units ran, by outcome.',
      advice: { explicitBucketBoundaries: DURATION_BUCKETS },
    },
  );
  private readonly wait = this.meter.createHistogram(
    'offscreen.worker.unit.wait.duration',
    {
      unit: 's',
      description: 'How long units waited between being offered and starting.',
      advice: { explicitBucketBoundaries: DURATION_BUCKETS },
    },
  );
  private readonly active = this.meter.createUpDownCounter(
    'offscreen.worker.unit.active',
    { unit: '{unit}', description: 'Units in flight.' },
  );
  private readonly stopped = this.meter.createCounter(
    'offscreen.worker.drain.units_stopped',
    {
      unit: '{unit}',
      description: 'Units stopped because the process was draining.',
    },
  );
  private readonly drain = this.meter.createHistogram(
    'offscreen.worker.drain.duration',
    {
      unit: 's',
      description:
        'From a shutdown signal until the source and its resources stopped.',
      advice: { explicitBucketBoundaries: DURATION_BUCKETS },
    },
  );
  private readonly unstarted = this.meter.createCounter(
    'offscreen.worker.unit.unstarted',
    {
      unit: '{unit}',
      description:
        'Units the source could not run: an Activity it could not start, or a failed Workflow task.',
    },
  );

  constructor(private readonly logger: Pick<Logger, 'info' | 'error'>) {}

  /** Runs one unit in its own span, counted and timed, its records written within it. */
  async observe<T>(unit: Unit<T>): Promise<T> {
    const labels = {
      ...this.labels(unit.identity),
      'offscreen.worker.unit.kind': unit.identity.unitKind,
    };
    if (unit.waitedMs !== undefined) {
      this.wait.record(Math.max(0, unit.waitedMs) / 1000, labels);
    }
    const span = this.startSpan(unit, labels);
    this.active.add(1, labels);
    const startedAt = performance.now();
    let outcome: UnitOutcome = 'completed';
    const inUnit = <R>(run: () => R): R =>
      context.with(trace.setSpan(unit.parent, span), run);
    inUnit(() => {
      this.write(
        { event: 'started', activity: unit.identity.unitKind },
        unit.identity,
      );
    });
    try {
      return await inUnit(unit.run);
    } catch (error) {
      const end = unit.classify(error);
      outcome = end.outcome;
      if (end.drainStopped) {
        this.stopped.add(1, labels);
      }
      throw error;
    } finally {
      this.active.add(-1, labels);
      const tookMs = performance.now() - startedAt;
      this.recordEnd(span, labels, outcome, tookMs);
      inUnit(() => {
        this.write(
          {
            event: this.endEvent(outcome),
            activity: unit.identity.unitKind,
            durationMs: Math.round(tookMs),
          },
          unit.identity,
        );
      });
      span.end();
    }
  }

  /**
   * Reports the source's cap, state and connection for the life of the process, so the last export
   * shows how it ended (WRK-39, WRK-40).
   */
  watchSource(source: SourceProbe): void {
    const labels = this.labels(source);
    this.meter
      .createObservableGauge('offscreen.worker.unit.limit', {
        unit: '{unit}',
        description: 'Units the source may run at once.',
      })
      .addCallback((result) => {
        result.observe(source.limit, labels);
      });
    this.meter
      .createObservableGauge('offscreen.worker.source.state', {
        unit: '1',
        description: '1 for the state the source is in.',
      })
      .addCallback((result) => {
        result.observe(1, {
          ...labels,
          'offscreen.worker.source.state': source.state(),
        });
      });
    this.meter
      .createObservableGauge('offscreen.worker.source.connected', {
        unit: '1',
        description:
          '1 while the Temporal frontend serves the workflow service.',
      })
      .addCallback(async (result) => {
        const serving = await source.connected().catch(() => false);
        result.observe(serving ? 1 : 0, labels);
      });
  }

  recordDrain(source: SourceIdentity, ms: number): void {
    this.drain.record(ms / 1000, this.labels(source));
  }

  /** Units the source was offered and could not run. */
  countUnrunnable(
    source: SourceIdentity,
    unitKind: unknown,
    units: number,
  ): void {
    this.unstarted.add(units, {
      ...this.labels(source),
      'offscreen.worker.unit.kind':
        typeof unitKind === 'string' ? unitKind : 'unknown',
    });
  }

  /** The labels every unit metric carries, named by the OpenTelemetry messaging conventions. */
  private labels({ role, system, source }: SourceIdentity) {
    return {
      'messaging.system': system,
      'messaging.destination.name': source,
      'offscreen.worker.role': role,
    };
  }

  /** The unit's one span, continuing the trace the unit carries. */
  private startSpan<T>(unit: Unit<T>, labels: Attributes): Span {
    return this.tracer.startSpan(
      `process ${unit.identity.source}`,
      {
        kind: SpanKind.CONSUMER,
        attributes: {
          ...labels,
          'messaging.operation.type': 'process',
          'messaging.message.id': unit.identity.unitId,
          'offscreen.worker.unit.attempt': unit.identity.attempt,
        },
      },
      unit.parent,
    );
  }

  private write(record: UnitRecord, identity: UnitIdentity): void {
    const { level, message, fields } = toUnitLogRecord(record, identity);
    this.logger[level](fields, message);
  }

  private recordEnd(
    span: Span,
    labels: Attributes,
    outcome: UnitOutcome,
    tookMs: number,
  ): void {
    this.duration.record(tookMs / 1000, {
      ...labels,
      'offscreen.worker.outcome': outcome,
    });
    span.setAttribute('offscreen.worker.outcome', outcome);
    if (outcome === 'retried' || outcome === 'dead_lettered') {
      // No message: an error's text may carry content.
      span.setStatus({ code: SpanStatusCode.ERROR });
    }
  }

  private endEvent(outcome: UnitOutcome): UnitRecord['event'] {
    return outcome === 'retried' || outcome === 'dead_lettered'
      ? 'failed'
      : outcome;
  }
}
