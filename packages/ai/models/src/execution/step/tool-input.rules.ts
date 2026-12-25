import { z } from 'zod';

/** What one provider frame adds to the input of one tool call. */
export interface InputPiece {
  readonly index: number | undefined;
  readonly id: string | undefined;
  readonly text: string;
}

const callSchema = z.object({
  index: z.number().nullish(),
  id: z.string().nullish(),
  function: z.object({ arguments: z.string().nullish() }).nullish(),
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
    text: call.function?.arguments ?? '',
  }));
}

/** Whether a whole input is neither JSON nor empty, which stands for `{}` (MOD-101, MOD-172). */
export function isCutOffInput(text: string): boolean {
  if (text.trim() === '') {
    return false;
  }
  try {
    JSON.parse(text);
    return false;
  } catch {
    return true;
  }
}
