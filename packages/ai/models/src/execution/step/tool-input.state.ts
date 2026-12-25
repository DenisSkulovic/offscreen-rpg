import type {
  LanguageModelV4Middleware,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider';
import {
  findInputPieces,
  isCutOffInput,
  isSameInputs,
} from './tool-input.rules.js';
import type { InputPiece } from './tool-input.rules.js';

type Part = LanguageModelV4StreamPart;

/**
 * The tool calls of one stream as the provider sent them, against those the adapter hands over. The adapter puts `{}` in
 * the place of an input it does not take and drops a call that never ended, and its parts do not tell (MOD-175).
 */
export class ToolInputState {
  readonly middleware: LanguageModelV4Middleware = {
    specificationVersion: 'v4',
    transformParams: async ({ params }) =>
      await Promise.resolve({ ...params, includeRawChunks: true }),
    wrapStream: async ({ doStream }) => {
      const result = await doStream();
      return { ...result, stream: this.readSource(result.stream.getReader()) };
    },
  };

  private readonly inputs = new Map<number, Pick<InputPiece, 'id' | 'text'>>();
  private readonly handed: string[] = [];
  /** Two calls came at one place, which the adapter makes one of. */
  private isMixed = false;

  /** Whether the calls handed over so far are not those the provider sent. */
  hasOtherCalls(): boolean {
    const sent = [...this.inputs.values()].map(({ text }) => text);
    return this.isMixed || !isSameInputs(sent, this.handed);
  }

  /** The source without its raw frames, and without the end of an input that was cut off (MOD-128). */
  private readSource(
    source: ReadableStreamDefaultReader<Part>,
  ): ReadableStream<Part> {
    return new ReadableStream<Part>(
      {
        pull: async (controller) => {
          const part = await this.readPart(source);
          if (part === undefined) {
            controller.close();
          } else {
            controller.enqueue(part);
          }
        },
        cancel: async (reason) => {
          await source.cancel(reason);
        },
      },
      { highWaterMark: 0 },
    );
  }

  private async readPart(
    source: ReadableStreamDefaultReader<Part>,
  ): Promise<Part | undefined> {
    for (;;) {
      const next = await source.read();
      if (next.done) {
        return undefined;
      }
      const part = next.value;
      if (part.type === 'raw') {
        findInputPieces(part.rawValue).forEach((piece) => {
          this.addPiece(piece);
        });
        continue;
      }
      if (part.type === 'tool-call') {
        this.handed.push(part.input);
      }
      if (part.type !== 'tool-input-end' || !this.isCutOff(part.id)) {
        return part;
      }
    }
  }

  /** A piece without a place belongs to the last call, as the adapter reads it. */
  private addPiece({ index, id, named, text }: InputPiece): void {
    const place = index ?? Math.max(-1, ...this.inputs.keys());
    const before = this.inputs.get(place);
    this.isMixed ||=
      named && before !== undefined && id !== undefined && id !== before.id;
    this.inputs.set(
      place,
      before === undefined
        ? { id, text }
        : { ...before, text: before.text + text },
    );
  }

  private isCutOff(id: string): boolean {
    const input = [...this.inputs.values()].find((sent) => sent.id === id);
    return input !== undefined && isCutOffInput(input.text);
  }
}
