// The agent turn (AGT-5 to AGT-38, AGT-67, AGT-68): deterministic, Workflow-safe code over ports.
import type { ModelMessage } from 'ai';
import type { Rejection } from '../context/context.types.js';
import { serializedBytes } from '../context/model-context.rules.js';
import { acceptResponse } from '../context/response.rules.js';
import { toolResultMessage } from '../context/tool-result.mapper.js';
import { admit } from './admission.rules.js';
import type { AdmittedTurn, TurnDefinition } from './admission.types.js';
import { toolReminder } from './corrections.rules.js';
import type { TurnCode, TurnOutcome } from './outcome.types.js';
import { answerMeaning, rejected } from './step.rules.js';
import type {
  Answer,
  Planned,
  Proposals,
  StepService,
} from './step.service.js';
import type { ToolBatchService } from './tool-batch.service.js';
import { TurnState } from './turn.state.js';

type Accepted = Partial<Pick<TurnOutcome, 'answer' | 'object' | 'submitted'>>;
/** What the turn does next: stop with an outcome, or carry on. */
type Next = TurnOutcome | undefined;

export class TurnService {
  constructor(
    private readonly steps: StepService,
    private readonly batches: ToolBatchService,
  ) {}

  async takeTurn(
    definition: TurnDefinition,
    admitted: AdmittedTurn,
  ): Promise<TurnOutcome> {
    const admission = admit(definition, admitted);
    if (typeof admission === 'string') {
      return {
        code: admission,
        notInvoked: [],
        effects: { applied: [], unresolved: [] },
        usage: { steps: 0, toolAttempts: 0, inputTokens: 0, outputTokens: 0 },
      };
    }
    const turn = new TurnState(admission);
    for (;;) {
      const step = this.steps.planStep(turn);
      if (typeof step === 'string') {
        return this.finish(turn, step);
      }
      const observed = await this.steps.generate(turn, step);
      if (typeof observed === 'string') {
        return this.finish(turn, observed);
      }
      const next =
        observed.kind === 'answer'
          ? this.takeAnswer(turn, observed, step)
          : await this.takeBatch(turn, observed, step);
      if (next !== undefined) {
        return next;
      }
    }
  }

  private finish(
    turn: TurnState,
    code: TurnCode,
    accepted: Accepted = {},
  ): TurnOutcome {
    return {
      code,
      ...(code === 'ok' ? accepted : {}),
      ...turn.effects.record(),
      usage: turn.budget.usage(),
    };
  }

  /** AGT-26 to AGT-30. */
  private takeAnswer(turn: TurnState, observed: Answer, step: Planned): Next {
    const { terminal } = turn.admission.definition;
    const meaning = answerMeaning(terminal, step.final, observed);
    if (meaning === 'continue') {
      return this.continueAfterText(turn, observed);
    }
    if (meaning === 'text' && typeof observed.text === 'string') {
      return this.finish(turn, 'ok', { answer: observed.text });
    }
    return meaning === 'object' && observed.object !== undefined
      ? this.finish(turn, 'ok', { object: observed.object })
      : this.finish(turn, 'invalid-answer');
  }

  /** AGT-28, AGT-81: a text answer is reminded while the limit allows, else the turn finishes. */
  private continueAfterText(turn: TurnState, observed: Answer): Next {
    const { caps, limits } = turn.admission;
    const said = acceptResponse(observed.responseMessages, [], caps);
    if (typeof said === 'string') {
      return this.finish(turn, rejected(said));
    }
    if (turn.reminded >= (limits.textReminders ?? 0)) {
      turn.budget.finishNext();
      return this.join(turn, said);
    }
    turn.reminded += 1;
    return this.join(turn, [...said, toolReminder(String(turn.submission))]);
  }

  /** AGT-9 to AGT-13, AGT-22, AGT-29: admit the batch and its response whole, then run it. */
  private async takeBatch(
    turn: TurnState,
    { calls, responseMessages }: Proposals,
    step: Planned,
  ): Promise<Next> {
    const { caps } = turn.admission;
    const refusal = this.batches.admit(turn, calls, step);
    const correctable =
      refusal === 'too-many-calls' || refusal === 'tool-limit';
    if (refusal !== undefined && !correctable) {
      return this.finish(turn, refusal);
    }
    const response = acceptResponse(responseMessages, calls, caps);
    if (typeof response === 'string') {
      return this.finish(turn, rejected(response));
    }
    calls.forEach((call) => turn.seenCallIds.add(call.toolCallId));
    const ran =
      refusal === undefined
        ? await this.batches.runCalls(turn, calls)
        : this.batches.refuseOverLimit(turn, calls, refusal, step.final);
    if ('code' in ran) {
      return this.finish(turn, ran.code, ran.accepted);
    }
    const toolMessage = toolResultMessage(calls, ran, caps);
    return this.join(
      turn,
      typeof toolMessage === 'string'
        ? toolMessage
        : [...response, toolMessage],
    );
  }

  /** Adds messages to the context, or names why they cannot join it (AGT-21, AGT-24). */
  private join(
    turn: TurnState,
    added: readonly ModelMessage[] | Rejection,
  ): Next {
    if (typeof added === 'string') {
      return this.finish(turn, rejected(added));
    }
    turn.messages = [...turn.messages, ...added];
    const bytes = serializedBytes({
      instructions: turn.admission.instructions,
      messages: turn.messages,
    });
    return bytes > turn.admission.caps.stepBytes
      ? this.finish(turn, 'context-limit')
      : undefined;
  }
}
