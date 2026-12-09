// Plain local facts `generateStep` assigns from its own branches, copied into a trace when the
// Activity ends. Nothing here calls out, so tracing cannot disturb custody.

export interface StepFacts {
  modelName?: string;
  transport?: string;
  dispatch?: string;
  settlement?: string;
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
  costUsd?: string;
  /** Set when provider identities conflict; dispatch must not return to `sent`. */
  dispatchConflict?: boolean;
}

export function createStepFacts(): StepFacts {
  return { dispatch: 'unknown' };
}

export function markDispatchSent(facts: StepFacts): void {
  if (facts.dispatch !== 'not_sent' && facts.dispatchConflict !== true) {
    facts.dispatch = 'sent';
  }
}

export function markDispatchConflict(facts: StepFacts): void {
  facts.dispatchConflict = true;
  facts.dispatch = 'unknown';
}

/** A try proven unsent has no charge to settle, so a later failed release says nothing. */
export function markUnacknowledged(facts: StepFacts): void {
  if (facts.dispatch !== 'not_sent') {
    facts.settlement = 'unacknowledged';
  }
}

const TOKEN_COUNT = /^(?:0|[1-9]\d{0,9})$/;
const MAX_TOKEN_COUNT = 2_147_483_647;

/** A count reported exactly once, in canonical form and within bounds; otherwise omitted. */
export function tokenCount(
  measurements: readonly {
    readonly state: string;
    readonly name: string;
    readonly value?: string;
  }[],
  name: 'input_tokens' | 'output_tokens',
): number | undefined {
  const [only, ...more] = measurements.filter((item) => item.name === name);
  if (only?.state !== 'known' || more.length > 0) {
    return undefined;
  }
  const { value = '' } = only;
  return TOKEN_COUNT.test(value) && Number(value) <= MAX_TOKEN_COUNT
    ? Number(value)
    : undefined;
}
