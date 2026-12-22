// What the host records about every unit, whatever its source: one span, the unit metrics, and
// the identity the role's records carry (WRK-13, WRK-38, WRK-39, WRK-42). Identifiers only, never
// content. Loaded after telemetry has started, so the meter and tracer are the exporting ones.
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  context,
  metrics,
  SpanKind,
  SpanStatusCode,
  trace,
  type Attributes,
  type Context,
  type Tracer,
} from '@opentelemetry/api';

/** Where a unit came from and what it is. */
export interface UnitIdentity {
  readonly role: string;
  /** The transport, as OpenTelemetry's `messaging.system`, for example `temporal`. */
  readonly system: string;
  /** The subscription it was claimed from, for example a task queue. */
  readonly source: string;
  readonly unitKind: string;
  readonly unitId: string;
  readonly attempt: number;
}

/** A failed unit is retried by its transport or ends in its terminal failed state. */
type UnitOutcome = 'completed' | 'cancelled' | 'retried' | 'dead_lettered';

export interface UnitEnd {
  readonly outcome: Exclude<UnitOutcome, 'completed'>;
  /** Stopped because the process was draining. */
  readonly drainStopped: boolean;
}

/** The start or the end of one unit, as the host records it (WRK-37). */
export interface UnitRecord {
  readonly event: 'started' | 'completed' | 'cancelled' | 'failed';
  /** The unit kind. */
  readonly activity: string;
  readonly durationMs?: number;
}
export type ReportUnit = (record: UnitRecord) => void;

const endEvent = (outcome: UnitOutcome): UnitRecord['event'] =>
  outcome === 'completed' || outcome === 'cancelled' ? outcome : 'failed';

export interface Unit<T> {
  readonly identity: UnitIdentity;
  /** The trace the unit carries, or the root context for a new trace. */
  readonly parent: Context;
  /** How long it waited before starting, where the transport says. */
  readonly waitedMs?: number | undefined;
  readonly run: () => Promise<T>;
  readonly classify: (error: unknown) => UnitEnd;
}

/** The instrumentation scope of the Worker's own spans and metrics. */
export const WORKER_SCOPE = 'offscreen.worker';

/** Seconds, from a quick unit to a long generation; the SDK's default buckets start at 5 s. */
export const DURATION_BUCKETS = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300,
  600,
];

const current = new AsyncLocalStorage<UnitIdentity>();

/** The unit this call runs within, if any. */
export function currentUnit(): UnitIdentity | undefined {
  return current.getStore();
}

/** The labels every unit metric carries, named by the OpenTelemetry messaging conventions. */
export function sourceLabels(role: string, system: string, source: string) {
  return {
    'messaging.system': system,
    'messaging.destination.name': source,
    'offscreen.worker.role': role,
  };
}

function unitInstruments() {
  const meter = metrics.getMeter(WORKER_SCOPE);
  const duration = meter.createHistogram('messaging.process.duration', {
    unit: 's',
    description: 'How long units ran, by outcome.',
    advice: { explicitBucketBoundaries: DURATION_BUCKETS },
  });
  const wait = meter.createHistogram('offscreen.worker.unit.wait.duration', {
    unit: 's',
    description: 'How long units waited between being offered and starting.',
    advice: { explicitBucketBoundaries: DURATION_BUCKETS },
  });
  const active = meter.createUpDownCounter('offscreen.worker.unit.active', {
    unit: '{unit}',
    description: 'Units in flight.',
  });
  const stopped = meter.createCounter('offscreen.worker.drain.units_stopped', {
    unit: '{unit}',
    description: 'Units stopped because the process was draining.',
  });
  return { duration, wait, active, stopped };
}

/** The unit's one span, continuing the trace the unit carries. */
function unitSpan<T>(tracer: Tracer, unit: Unit<T>, labels: Attributes) {
  const { identity } = unit;
  return tracer.startSpan(
    `process ${identity.source}`,
    {
      kind: SpanKind.CONSUMER,
      attributes: {
        ...labels,
        'messaging.operation.type': 'process',
        'messaging.message.id': identity.unitId,
        'offscreen.worker.unit.attempt': identity.attempt,
      },
    },
    unit.parent,
  );
}

/** Creates the unit instruments once per source. */
export function unitObserver(report: ReportUnit) {
  const { duration, wait, active, stopped } = unitInstruments();
  const tracer = trace.getTracer(WORKER_SCOPE);

  /** Runs one unit in its own span, counted and timed, with its identity in scope. */
  return async function observe<T>(unit: Unit<T>): Promise<T> {
    const { identity } = unit;
    const labels = {
      ...sourceLabels(identity.role, identity.system, identity.source),
      'offscreen.worker.unit.kind': identity.unitKind,
    };
    if (unit.waitedMs !== undefined) {
      wait.record(Math.max(0, unit.waitedMs) / 1000, labels);
    }
    const span = unitSpan(tracer, unit, labels);
    active.add(1, labels);
    const startedAt = performance.now();
    let outcome: UnitOutcome = 'completed';
    const inUnit = <R>(run: () => R): R =>
      context.with(trace.setSpan(unit.parent, span), () =>
        current.run(identity, run),
      );
    inUnit(() => {
      report({ event: 'started', activity: identity.unitKind });
    });
    try {
      return await inUnit(unit.run);
    } catch (error) {
      const end = unit.classify(error);
      outcome = end.outcome;
      if (end.drainStopped) {
        stopped.add(1, labels);
      }
      throw error;
    } finally {
      active.add(-1, labels);
      const tookMs = performance.now() - startedAt;
      duration.record(tookMs / 1000, {
        ...labels,
        'offscreen.worker.outcome': outcome,
      });
      span.setAttribute('offscreen.worker.outcome', outcome);
      if (outcome === 'retried' || outcome === 'dead_lettered') {
        // No message: an error's text may carry content.
        span.setStatus({ code: SpanStatusCode.ERROR });
      }
      inUnit(() => {
        report({
          event: endEvent(outcome),
          activity: identity.unitKind,
          durationMs: Math.round(tookMs),
        });
      });
      span.end();
    }
  };
}
