import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

/** What one provider frame adds to the input of one tool call. */
export interface InputPiece {
  readonly index: number | undefined;
  readonly id: string | undefined;
  /** It names a tool, as the first piece of a call does. */
  readonly named: boolean;
  readonly text: string;
}

const callSchema = z.object({
  index: z.number().nullish(),
  id: z.string().nullish(),
  function: z
    .object({ name: z.string().nullish(), arguments: z.string().nullish() })
    .nullish(),
});
const frameSchema = z.object({
  choices: z.array(
    z.object({
      delta: z.object({ tool_calls: z.array(callSchema).nullish() }).nullish(),
    }),
  ),
});

/** The tool-call input in one frame as the provider sent it; the adapter reads the first choice only. */
export function findInputPieces(frame: unknown): readonly InputPiece[] {
  const calls =
    frameSchema.safeParse(frame).data?.choices[0]?.delta?.tool_calls ?? [];
  return calls.map((call) => ({
    index: call.index ?? undefined,
    id: call.id ?? undefined,
    named: typeof call.function?.name === 'string',
    text: call.function?.arguments ?? '',
  }));
}

/** Whether two sets of whole inputs are the same, in any order (MOD-175). */
export function isSameInputs(
  sent: readonly string[],
  handed: readonly string[],
): boolean {
  return isDeepStrictEqual(
    sent.map(toWhole).toSorted(),
    handed.map(toWhole).toSorted(),
  );
}

/** Whether an input ended before it was JSON; an empty one was not cut off (MOD-128, MOD-172). */
export function isCutOffInput(text: string): boolean {
  try {
    JSON.parse(toWhole(text));
    return false;
  } catch {
    return true;
  }
}

/** An empty input stands for `{}` (MOD-172). */
function toWhole(text: string): string {
  const input = text.trim();
  return input === '' ? '{}' : input;
}
