import type { GuardedTransportClient } from '../transport/guarded-transport.client.js';
import type { SendContext } from '../transport/transport.types.js';
import { toWireDigest } from '../transport/transport.rules.js';
import { toRecordedAnswer } from './recorded-answer.mapper.js';
import type { AnsweredExchange } from './recorded-answer.mapper.js';
import type { RecordedAnswer } from './recorded-answer.schema.js';

type RecordedTransport = Pick<
  GuardedTransportClient,
  'buildFetch' | 'providerSettings' | 'supplier'
>;

/** A step's transport that also hands each whole answer to `record`; the step gets the same bytes, failure and cancellation (MOD-200, MOD-204). */
export class RecordingClient {
  constructor(
    private readonly transport: RecordedTransport,
    private readonly record: (answer: RecordedAnswer) => unknown,
  ) {}

  providerSettings(): ReturnType<RecordedTransport['providerSettings']> {
    return this.transport.providerSettings();
  }

  buildFetch(ctx: SendContext): typeof fetch {
    return async (input, init) => {
      let requestSha256 = '';
      const send = this.transport.buildFetch({
        ...ctx,
        consume: (wire) => {
          requestSha256 = toWireDigest(wire);
          return ctx.consume(wire);
        },
      });
      const response = await send(input, init);
      return this.recordWhenWhole(response, requestSha256);
    };
  }

  private recordWhenWhole(response: Response, requestSha256: string): Response {
    const { status, statusText, headers, body } = response;
    if (status !== 200 || body === null) {
      return response;
    }
    const { supplier } = this.transport;
    const exchange = { requestSha256, supplier, headers };
    const passed = this.passThrough(body.getReader(), (whole) => {
      // Never awaited: a record that fails is not the step's failure (MOD-204).
      this.handOver(exchange, whole).catch(() => {
        void 0;
      });
    });
    return new Response(passed, { status, statusText, headers });
  }

  /** The source's chunks as they are; `onEnd` gets them together only when the source ended by itself (MOD-203). */
  private passThrough(
    source: ReadableStreamDefaultReader<Uint8Array>,
    onEnd: (whole: Uint8Array) => void,
  ): ReadableStream<Uint8Array> {
    const chunks: Uint8Array[] = [];
    let cancelled = false;
    return new ReadableStream<Uint8Array>(
      {
        pull: async (controller) => {
          const next = await source.read();
          // A cancel ends a waiting read as if the source were done.
          if (cancelled) {
            return;
          }
          if (next.done) {
            onEnd(Buffer.concat(chunks));
            controller.close();
            return;
          }
          chunks.push(next.value);
          controller.enqueue(next.value);
        },
        cancel: (reason) => {
          cancelled = true;
          return source.cancel(reason);
        },
      },
      { highWaterMark: 0 },
    );
  }

  /** `record` is called before the first wait, so the answer is handed over before the body ends. */
  private async handOver(
    exchange: AnsweredExchange,
    body: Uint8Array,
  ): Promise<void> {
    const answer = toRecordedAnswer(exchange, body);
    if (answer !== undefined) {
      await this.record(answer);
    }
  }
}
