import type { PreviewHandoffState } from './preview-handoff.state.js';
import type { StepStreamReader } from './provider-model.client.js';
import type { StreamGuardState } from './stream-guard.state.js';

type Cleanup = 'confirmed' | 'unconfirmed';

const utf8 = new TextEncoder();

/** The one stream of a step being read: its stop, its first failure and whether its source acknowledged a cancel. */
export class StepStreamState {
  private cancelled: Promise<unknown> | undefined;

  constructor(
    private readonly reader: StepStreamReader,
    private readonly guard: Pick<
      StreamGuardState,
      'stop' | 'sourceCancellation'
    >,
  ) {}

  /** Reads to the end, offering the text and tool inputs to the preview; answers the stream's first error, if it had one. */
  async readAll(
    signal: AbortSignal,
    preview: Pick<PreviewHandoffState<string>, 'offer'> | undefined,
  ): Promise<unknown> {
    const stop = (): void => {
      this.stop();
    };
    if (signal.aborted) {
      stop();
    } else {
      signal.addEventListener('abort', stop, { once: true });
    }
    const streamError = await this.readParts(preview);
    signal.removeEventListener('abort', stop);
    return streamError;
  }

  /**
   * Only a resolved source cancel confirms; a rejected one does not (MOD-80). The outer SDK reader's own cancel is read for
   * completion only: it rejects on an already-errored stream, which says nothing about the source.
   */
  async confirmCancellation(cleanupMs: number): Promise<Cleanup> {
    const acknowledged = [
      this.cancelled?.then(() => true),
      this.guard.sourceCancellation()?.then(
        () => true,
        () => false,
      ),
    ].filter((p) => p !== undefined);
    if (acknowledged.length === 0) {
      return 'confirmed';
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = await Promise.race([
      Promise.all(acknowledged).then((all): Cleanup =>
        all.every(Boolean) ? 'confirmed' : 'unconfirmed',
      ),
      new Promise<'unconfirmed'>((resolve) => {
        timer = setTimeout(() => {
          resolve('unconfirmed');
        }, cleanupMs);
      }),
    ]);
    clearTimeout(timer);
    return cleanup;
  }

  /** What a part shows the preview: the reply's words and each tool call's input between its marks, never reasoning. */
  private previewOf(
    part: Awaited<ReturnType<StepStreamReader['read']>>['value'],
  ): string | undefined {
    if (part?.type === 'text-delta') {
      return part.text;
    }
    if (part?.type === 'tool-input-start') {
      return `\n[tool ${part.toolName}]\n`;
    }
    if (part?.type === 'tool-input-delta') {
      return part.delta;
    }
    return part?.type === 'tool-input-end' ? '\n[/tool]\n' : undefined;
  }

  private stop(): void {
    this.guard.stop('stopped');
    this.cancelled ??= Promise.allSettled([this.reader.cancel()]);
  }

  private async readParts(
    preview: Pick<PreviewHandoffState<string>, 'offer'> | undefined,
  ): Promise<unknown> {
    let streamError: unknown;
    try {
      for (;;) {
        const next = await this.reader.read();
        if (next.done) {
          break;
        }
        const part = next.value;
        if (part.type === 'error') {
          streamError ??= part.error;
        }
        const text = this.previewOf(part);
        if (text !== undefined) {
          preview?.offer(text, utf8.encode(text).byteLength);
        }
      }
    } catch (error) {
      streamError ??= error;
    }
    return streamError;
  }
}
