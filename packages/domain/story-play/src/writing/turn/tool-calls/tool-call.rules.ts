import type { InvocationResult } from '@offscreen/agents/composition';

/** The tool that ends a turn: its effect is the seal of the attempt. */
export const SUBMIT = 'submit';

/** What an accepted submission answers, for one that is not run again (SP-248). */
export const decideSealedSubmission = (
  attemptId: string,
): InvocationResult => ({
  outcome: { kind: 'ok', output: { sealed: true } },
  disposition: { kind: 'known-applied', receiptRef: attemptId },
});

/** The kinds of what was thrown, down its causes: names and codes, never a message (SP-281, SP-174). */
export function describeCause(cause: unknown): string {
  const kinds: string[] = [];
  let thrown = cause;
  while (thrown instanceof Error && kinds.length < 5) {
    const code =
      'code' in thrown &&
      typeof thrown.code === 'string' &&
      /^\w{1,40}$/u.test(thrown.code)
        ? ` ${thrown.code}`
        : '';
    kinds.push(`${thrown.name}${code}`);
    thrown = thrown.cause;
  }
  return kinds.length === 0 ? 'no error' : kinds.join(', ');
}
