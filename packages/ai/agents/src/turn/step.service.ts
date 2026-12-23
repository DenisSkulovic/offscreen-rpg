// One step of a turn (AGT-5 to AGT-7, AGT-32, AGT-33): whether the turn may go on, what the step is
// offered, and the generation request.
import type { Step } from './budget.state.js';
import type { TurnCode } from './outcome.types.js';
import type { StepObservation, TurnPorts } from './ports.types.js';
import { finalInstructions, unsuccessful } from './step.rules.js';
import type { TurnState } from './turn.state.js';

export type Planned = Step & Readonly<{ exposure: readonly string[] }>;
export type Answer = Extract<StepObservation, { kind: 'answer' }>;
export type Proposals = Extract<StepObservation, { kind: 'proposals' }>;

export class StepService {
  constructor(
    private readonly ports: Pick<
      TurnPorts,
      'generateStep' | 'now' | 'isCancelled'
    >,
  ) {}

  /** Why the turn stops before its next port call, if it does. */
  findHalt(deadlineAt: number): TurnCode | undefined {
    if (this.ports.isCancelled()) {
      return 'cancelled';
    }
    return this.ports.now() >= deadlineAt ? 'deadline' : undefined;
  }

  /** The next step and the tools it exposes, or why the turn stops first (AGT-32, AGT-33). */
  planStep(turn: TurnState): Planned | TurnCode {
    const step =
      this.findHalt(turn.admission.limits.deadlineAt) ??
      turn.budget.plan(this.ports.now());
    if (typeof step === 'string') {
      return step;
    }
    const exposure = step.final
      ? [turn.submission].filter((name): name is string => name !== undefined)
      : turn.admission.definition.tools.map((tool) => tool.name);
    return { ...step, exposure };
  }

  /** AGT-5 to AGT-7: one generation request, its failures, and its counted usage. */
  async generate(
    turn: TurnState,
    step: Planned,
  ): Promise<Answer | Proposals | TurnCode> {
    const { instructions, limits, definition, turnId } = turn.admission;
    let observed: StepObservation;
    try {
      observed = await this.ports.generateStep({
        stepId: `${turnId}:s${String(step.number)}`,
        instructions: step.final
          ? finalInstructions(instructions, turn.submission)
          : instructions,
        messages: turn.messages,
        exposure: step.exposure,
        finalOnly: step.final,
        terminal: definition.terminal,
        remaining: {
          deadlineAt: limits.deadlineAt,
          inputTokens: step.inputOffered,
          outputTokens: step.outputOffered,
        },
      });
    } catch {
      return 'generation-failed';
    }
    if (observed.kind !== 'answer' && observed.kind !== 'proposals') {
      return unsuccessful(observed);
    }
    turn.budget.count(observed.usage, step);
    return this.findHalt(limits.deadlineAt) ?? observed;
  }
}
