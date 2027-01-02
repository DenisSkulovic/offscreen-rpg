import { Injectable } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';

export type StreamKind = 'participant' | 'developer';

export type StreamEnd =
  'reader_left' | 'not_allowed' | 'no_answer' | 'stopping' | 'source_failed';

/**
 * How many event streams the process holds open, and why each ended (API-136 to API-138).
 * Created after telemetry has started: a meter taken earlier stays a no-op.
 */
@Injectable()
export class StreamFiguresClient {
  private readonly meter = metrics.getMeter('offscreen.http');
  private readonly open = this.meter.createUpDownCounter(
    'offscreen.http.stream.open',
    { unit: '{stream}' },
  );
  private readonly ends = this.meter.createCounter(
    'offscreen.http.stream.ended',
    { unit: '{stream}' },
  );

  /** Counts one open stream; the answer counts its end, by the first reason given. */
  opened(kind: StreamKind): (end: StreamEnd) => void {
    const attributes = { 'offscreen.stream.kind': kind };
    this.count(() => {
      this.open.add(1, attributes);
    });
    let over = false;
    return (end) => {
      if (over) {
        return;
      }
      over = true;
      this.count(() => {
        this.open.add(-1, attributes);
        this.ends.add(1, { ...attributes, 'offscreen.stream.end': end });
      });
    };
  }

  private count(record: () => void): void {
    try {
      record();
    } catch {
      // A telemetry fault never reaches a stream.
    }
  }
}
