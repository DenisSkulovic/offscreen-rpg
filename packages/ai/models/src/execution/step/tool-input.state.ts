import type {
  LanguageModelV4Middleware,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider';
import { findInputPieces, isCutOffInput } from './tool-input.rules.js';
import type { InputPiece } from './tool-input.rules.js';

type Part = LanguageModelV4StreamPart;

/**
 * The tool-call inputs of one stream as the provider sent them. The adapter puts `{}` in the place of an input that is
 * no JSON and ends it like a whole one, so what was cut off can be told only from the provider's own frames (MOD-101).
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

  hasCutOff(): boolean {
    return [...this.inputs.values()].some(({ text }) => isCutOffInput(text));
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
      } else if (part.type !== 'tool-input-end' || !this.isCutOff(part.id)) {
        return part;
      }
    }
  }

  /** A piece without a place belongs to the last call, as the adapter reads it. */
  private addPiece({ index, id, text }: InputPiece): void {
    const place = index ?? Math.max(this.inputs.size - 1, 0);
    const before = this.inputs.get(place);
    this.inputs.set(
      place,
      before === undefined
        ? { id, text }
        : { ...before, text: before.text + text },
    );
  }

  private isCutOff(id: string): boolean {
    return [...this.inputs.values()].some(
      (input) => input.id === id && isCutOffInput(input.text),
    );
  }
}
