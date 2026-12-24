// The one stream of a step being read: its stop, its first failure and whether its source acknowledged a cancel.
import type { PreviewHandoffState } from './preview-handoff.state.js';
import type { StepStreamReader } from './provider-model.client.js';
import type { StreamGuardState } from './stream-guard.state.js';

const utf8 = new TextEncoder();

type Cleanup = 'confirmed' | 'unconfirmed';

export class StepStreamState {
  private cancelled: Promise<void> | undefined;

  constructor(
    private readonly reader: StepStreamReader,
    private readonly guard: Pick<
      StreamGuardState,
      'stop' | 'sourceCancellation'
    >,
  ) {}

  /** Reads to the end, offering the text to the preview; answers the stream's first error, if it had one. */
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
   * Only a resolved source cancel confirms; a rejected one does not. The outer SDK reader's own cancel is read for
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

  private stop(): void {
    this.guard.stop('stopped');
    this.cancelled ??= this.reader.cancel().catch(() => undefined);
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
        if (part.type === 'text-delta') {
          preview?.offer(part.text, utf8.encode(part.text).byteLength);
        } else if (part.type === 'error') {
          streamError ??= part.error;
        }
      }
    } catch (error) {
      streamError ??= error;
    }
    return streamError;
  }
}
