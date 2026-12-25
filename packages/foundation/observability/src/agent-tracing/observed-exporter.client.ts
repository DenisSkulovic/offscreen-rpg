import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace-base';

/** The exporter it wraps, remembering whether any export failed, so shutdown can report it. */
export class ObservedExporter implements SpanExporter {
  private anyFailed = false;

  constructor(private readonly exporter: SpanExporter) {}

  export(
    spans: ReadableSpan[],
    done: Parameters<SpanExporter['export']>[1],
  ): void {
    this.exporter.export(spans, (result) => {
      // `ExportResultCode.SUCCESS` is 0; compared as a number so duplicate API enum copies
      // do not clash.
      const code: number = result.code;
      if (code !== 0) {
        this.anyFailed = true;
      }
      done(result);
    });
  }

  async shutdown(): Promise<void> {
    await this.exporter.shutdown();
  }

  async forceFlush(): Promise<void> {
    await (this.exporter.forceFlush?.() ?? Promise.resolve());
  }

  failed(): boolean {
    return this.anyFailed;
  }
}
