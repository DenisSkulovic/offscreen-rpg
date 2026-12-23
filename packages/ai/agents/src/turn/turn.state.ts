// What one turn remembers between its steps. Created per turn; never shared.
import type { ModelMessage } from 'ai';
import type { Admission } from './admission.types.js';
import { BudgetState } from './budget.state.js';
import { EffectsState } from './effects.state.js';

export class TurnState {
  messages: readonly ModelMessage[];
  /** Text answers reminded so far (AGT-81). */
  reminded = 0;
  readonly seenCallIds = new Set<string>();
  /** The submission tool of a tool terminal. */
  readonly submission: string | undefined;
  readonly budget: BudgetState;
  readonly effects: EffectsState;

  constructor(readonly admission: Admission) {
    const { terminal, tools } = admission.definition;
    this.messages = admission.messages;
    this.submission = typeof terminal === 'object' ? terminal.tool : undefined;
    this.budget = new BudgetState(
      admission.limits,
      this.submission !== undefined,
    );
    this.effects = new EffectsState(admission.turnId, admission.limits, tools);
  }
}
