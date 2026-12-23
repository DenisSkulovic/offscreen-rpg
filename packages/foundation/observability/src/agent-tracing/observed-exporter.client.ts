import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace-base';

/** `ExportResultCode.SUCCESS` is 0; compared as a number so duplicate API enum copies do not clash. */
function exportFailed(code: number): boolean {
  return code !== 0;
}

/** The exporter it wraps, remembering whether any export failed, so shutdown can report it. */
export class ObservedExporter implements SpanExporter {
  private anyFailed = false;

  constructor(private readonly exporter: SpanExporter) {}

  export(
    spans: ReadableSpan[],
    done: Parameters<SpanExporter['export']>[1],
  ): void {
    this.exporter.export(spans, (result) => {
      if (exportFailed(result.code)) {
        this.anyFailed = true;
      }
      done(result);
    });
  }

  shutdown(): Promise<void> {
    return this.exporter.shutdown();
  }

  forceFlush(): Promise<void> {
    return this.exporter.forceFlush?.() ?? Promise.resolve();
  }

  failed(): boolean {
    return this.anyFailed;
  }
}
