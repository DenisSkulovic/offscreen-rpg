import {
  composeAgent,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import type { Db } from '@offscreen/db';
import type { ProfilePinService } from '@offscreen/storyteller';
import { submitBinding } from '../attempt/submit.js';
import type { ExecutionPolicy } from '../story-play.types.js';
import { stepToolBindings } from '../workspace/step-tools.js';
import { createToolRuntime } from '../workspace/tool-runtime.js';
import type { RunningAttempt } from './running-attempt.types.js';
import { calculateTurnLimits } from './turn-limits.rules.js';

const TOOL_VERSION = '1.0.0';

/** What the Storyteller is told: its instructions and the first message of the turn. */
export interface Briefing {
  readonly instructions: string;
  readonly userInput: string;
}

/** Prepares everything the Storyteller needs for one turn. */
export class TurnPreparationService {
  constructor(
    private readonly db: Db,
    private readonly policy: ExecutionPolicy,
    private readonly composeBriefing: (
      attempt: RunningAttempt,
    ) => Promise<Briefing>,
    private readonly skillSources: Pick<ProfilePinService, 'openSkills'>,
  ) {}

  /**
   * The briefing is the step's captured configuration (SP-53); the tools are the step's and `submit`,
   * with as much work as the policy allows (SP-54, SP-197).
   */
  async prepare(attempt: RunningAttempt, signal: AbortSignal) {
    const { db } = this;
    const { storyId, stepId, attemptId, kind, mode } = attempt;
    const limits = this.policy[kind][mode];
    const bindings: LocalToolBinding[] = [
      ...(await stepToolBindings({
        db,
        storyId,
        stepId,
        attemptId,
        skillSources: this.skillSources,
      })),
      // What a passage offers next must fit what the next step may spend.
      submitBinding(db, attempt, this.policy.continuation[mode]),
    ];
    const composed = composeAgent({
      tools: bindings.map((binding) => ({ binding, version: TOOL_VERSION })),
      terminal: { tool: 'submit' },
      limits: { maxSteps: limits.steps, maxToolCalls: limits.toolCalls },
    });
    if (!composed.ok) {
      throw new Error(`the Storyteller does not compose: ${composed.code}`);
    }
    const { instructions, userInput } = await this.composeBriefing(attempt);
    const deadlineAt = attempt.startedAt.getTime() + limits.deadlineMs;
    const runtime = createToolRuntime({
      db,
      storyId,
      attemptId,
      bindings,
      signal,
    });
    return {
      invoke: runtime.invokeTool,
      names: new Set(bindings.map((binding) => binding.name)),
      agent: { ...composed.definition, instructions },
      userInput,
      toolsFor: composed.bindings.toolsFor.bind(composed.bindings),
      limits: calculateTurnLimits(limits, deadlineAt),
    };
  }
}

export type PreparedTurn = Awaited<
  ReturnType<TurnPreparationService['prepare']>
>;
