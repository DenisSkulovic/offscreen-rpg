/** A span that is not written yet, as plain data: what another process needs to name it. */
export interface PlannedSpan {
  readonly traceId: string;
  /** Absent when the span begins its trace. */
  readonly parentSpanId?: string;
  readonly spanId: string;
  readonly startedAtMs: number;
}

/** What is known of a planned span once it has ended. */
export interface PlannedSpanEnd {
  /** The instrumentation scope it is written under, as the hosts admit spans by it. */
  readonly scope: string;
  readonly name: string;
  readonly attributes?: Record<string, string | number | boolean>;
  readonly failed: boolean;
}

export class PlannedSpanClient {
  plan(key: string): PlannedSpan {
    throw new Error(`not built: ${key}`);
  }

  under<T>(planned: PlannedSpan, work: () => T): T {
    throw new Error(`not built: ${planned.spanId} ${work.name}`);
  }

  write(planned: PlannedSpan, end: PlannedSpanEnd): void {
    throw new Error(`not built: ${planned.spanId} ${end.name}`);
  }
}
