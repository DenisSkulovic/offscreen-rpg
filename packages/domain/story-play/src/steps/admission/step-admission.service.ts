import { randomUUID } from 'node:crypto';
import type { Tx } from '@offscreen/db';
import type { ChooseInput, RetryInput } from '../../schemas/shapes.schema.js';
import type {
  FundedTransaction,
  SpendingService,
} from '../../spending/spending.service.js';
import type { StoryAccessService } from '../../story/story-access.service.js';
import { Refused } from '../../story/story-play.errors.js';
import type {
  Actor,
  Mode,
  Result,
  StepKind,
  Refusal,
  StepPolicy,
} from '../../story/story-play.types.js';
import type { TurnRecordService } from '@offscreen/agents/persistence';
import {
  choiceRefusal,
  decideRetry,
  findRepeatedStep,
  setupRetryRefusal,
} from './next-step.rules.js';
import type { StepAdmissionRepository } from './step-admission.repository.js';
import type { StorySetting } from '../../story/story-setting.repository.js';
import {
  admissionRefusal,
  modeRefusal,
  toUsageAllocation,
  type AdmissionRequest,
  type AdmissionSettings,
} from './step-admission.rules.js';
import { modeSchema } from '../../schemas/shapes.schema.js';
import type { StartOffer } from '../../schemas/responses.schema.js';

/** What Usage counts apart from pictures: setups, openings and continuations (SP-460). */
const STEP_PURPOSE = 'story-step';

/** The story that a command opens a step for. */
export interface StepRequest {
  readonly storyId: string;
}

/** The first setup of the story that a start makes, as the participant asked for it. */
export interface FirstSetup extends StorySetting, StepRequest {}

/** The step a command led to; it has a new attempt only when this call opened it. */
export interface AdmittedStep {
  readonly stepId: string;
  readonly newAttemptId?: string;
}

export interface NextAttempt {
  readonly attemptId: string;
  /** True when this retry was made before and its attempt is the answer (SP-41). */
  readonly replayed: boolean;
}

interface NewAttempt {
  readonly storyId: string;
  readonly stepId: string;
  /** 1 for a new step, one more for each retry of it. */
  readonly number: number;
  readonly kind: StepKind;
  readonly mode: Mode;
}

/**
 * Opens a step of a story and admits an attempt at it, once, inside the caller's funded
 * transaction: checks it is allowed, sets its cost aside and records it.
 */
export class StepAdmissionService {
  constructor(
    private readonly access: Pick<
      StoryAccessService,
      | 'lockStory'
      | 'lockForPlay'
      | 'readConfiguration'
      | 'findSetting'
      | 'readMode'
    >,
    private readonly records: Pick<
      StepAdmissionRepository,
      keyof StepAdmissionRepository
    >,
    private readonly turns: Pick<TurnRecordService, 'open'>,
    private readonly spending: Pick<
      SpendingService,
      'lockPayer' | 'openOperation' | 'findFundsRefusal'
    >,
    private readonly settings: AdmissionSettings,
  ) {}

  /**
   * A start's step is the story's first setup (SP-358). A refusal is thrown, so the story just
   * created is rolled back with everything else.
   */
  async openFirst(
    funding: FundedTransaction,
    actor: Actor,
    first: FirstSetup,
  ): Promise<{ readonly stepId: string; readonly attemptId: string }> {
    const { storyId, mode } = first;
    const { stepId } = await this.saveFirstSetup(funding.tx, first);
    const attemptId = await this.admit(funding, actor, {
      storyId,
      stepId,
      number: 1,
      kind: 'setup',
      mode,
    });
    return { stepId, attemptId };
  }

  /**
   * The story's mode and setup step 1, with the first revision of its configuration; what the
   * first passage would be given stands beside it (SP-444, SP-450).
   */
  async saveFirstSetup(tx: Tx, { storyId, mode, inspect }: FirstSetup) {
    this.requireAdmissible({ mode, inspect });

    await this.access.lockStory(tx, storyId);
    const configuration = await this.access.readConfiguration(tx, storyId, 1);
    await this.records.saveSetting(tx, storyId, { mode, inspect });
    const stepId = randomUUID();
    const step = { stepId, storyId, number: 1, configuration };
    await this.records.saveSetupStep(tx, step);
    return {
      stepId,
      configuration,
      openingPolicy: this.readPolicy('opening', mode),
    };
  }

  /** The next setup step of a story, written with its current configuration. */
  async openSetup(
    funding: FundedTransaction,
    actor: Actor,
    { storyId }: StepRequest,
  ): Promise<{ readonly stepId: string; readonly attemptId: string }> {
    const { tx } = funding;
    const kind = 'setup';
    await this.access.lockForPlay(tx, actor, storyId);
    const mode = await this.access.readMode(tx, storyId);
    this.requireAdmissible({ mode });

    const number = (await this.records.findLatestSetupNumber(tx, storyId)) + 1;
    const configuration = await this.access.readConfiguration(tx, storyId);
    const stepId = randomUUID();
    const step = { stepId, storyId, number, configuration };
    await this.records.saveSetupStep(tx, step);

    const attemptId = await this.admit(funding, actor, {
      storyId,
      stepId,
      number: 1,
      kind,
      mode,
    });
    return { stepId, attemptId };
  }

  /** The story begins: its opening step after its setup, with the current revision (SP-368). */
  async openAfterSetup(
    funding: FundedTransaction,
    actor: Actor,
    { storyId }: StepRequest,
  ): Promise<{ readonly stepId: string; readonly attemptId: string }> {
    const { tx } = funding;
    const kind = 'opening';
    await this.access.lockForPlay(tx, actor, storyId);
    const mode = await this.access.readMode(tx, storyId);
    this.requireAdmissible({ mode });

    const configuration = await this.access.readConfiguration(tx, storyId);
    const stepId = randomUUID();
    await this.records.saveOpeningStep(tx, { stepId, storyId, configuration });

    const attemptId = await this.admit(funding, actor, {
      storyId,
      stepId,
      number: 1,
      kind,
      mode,
    });
    return { stepId, attemptId };
  }

  /** The step the story begins with. */
  async findOpeningStep(tx: Tx, storyId: string) {
    return await this.records.findOpeningStep(tx, storyId);
  }

  /** The setup that the story's first passage would rest on; none before one was published. */
  async findCurrentSetup(tx: Tx, storyId: string) {
    return await this.records.findCurrentSetup(tx, storyId);
  }

  /** What an earlier start gave the story; refused to a participant who may no longer play it (SP-99). */
  async findEarlierStart(tx: Tx, actor: Actor, storyId: string) {
    await this.access.lockForPlay(tx, actor, storyId);
    const setting = await this.access.findSetting(tx, storyId);
    const step = await this.records.findStartedStep(tx, storyId);
    return { setting, stepId: step?.id ?? null };
  }

  /** The same choice again finds its step before anything else is asked of it (SP-22). */
  async continueFrom(
    funding: FundedTransaction,
    actor: Actor,
    choice: ChooseInput,
  ): Promise<AdmittedStep> {
    const { tx } = funding;
    const { storyId, passage } = choice;
    await this.access.lockForPlay(tx, actor, storyId);
    const made = await this.records.findChoice(tx, storyId, passage);
    const repeatedStepId = findRepeatedStep(choice, made);
    if (repeatedStepId !== undefined) {
      return { stepId: repeatedStepId };
    }

    const latest = await this.records.findLatestPassage(tx, storyId);
    const refusal = choiceRefusal(choice, latest, made);
    if (refusal !== undefined) {
      throw new Refused(refusal);
    }
    return await this.openContinuation(funding, actor, choice);
  }

  /** The new attempt starts from the step's own base and captured configuration (SP-40 to SP-44). */
  async retry(
    funding: FundedTransaction,
    actor: Actor,
    { storyId, attemptId }: RetryInput,
  ): Promise<NextAttempt> {
    const { tx } = funding;
    await this.access.lockForPlay(tx, actor, storyId);
    const found = await this.records.findRetried(tx, storyId, attemptId);
    if (found === undefined) {
      throw new Refused({ refused: 'not_found' });
    }
    const { attempt, step } = found;
    const next = await this.records.findNumbered(
      tx,
      step.id,
      attempt.number + 1,
    );
    const decision = decideRetry({ attempt, step, next });
    if (decision.kind === 'repeated') {
      return { attemptId: decision.attemptId, replayed: true };
    }
    if (decision.kind === 'refused') {
      throw new Refused(decision.refusal);
    }

    const { number, step: kind } = decision;
    if (kind === 'setup') {
      const refusal = await this.findSetupRetryRefusal(tx, step);
      if (refusal !== undefined) {
        throw new Refused(refusal);
      }
    }
    const mode = await this.access.readMode(tx, storyId);
    this.requireAdmissible({ mode });
    const newAttemptId = await this.admit(funding, actor, {
      storyId,
      stepId: step.id,
      number,
      kind,
      mode,
    });
    return { attemptId: newAttemptId, replayed: false };
  }

  readPolicy(kind: StepKind, mode: Mode): StepPolicy {
    return this.settings.policy[kind][mode];
  }

  /**
   * SP-200, SP-461: whether a start in the mode is offered and would be opened now, read before
   * the participant's first click. Nothing is admitted, reserved or changed (SP-98, SP-404).
   */
  async readStartOffer(
    actor: Actor,
    requested: unknown,
  ): Promise<Result<StartOffer>> {
    const parsed = modeSchema.safeParse(requested);
    if (!parsed.success) {
      return { refused: 'invalid_request' };
    }
    const mode = parsed.data;
    return (
      modeRefusal(this.settings, mode) ??
      (await this.checkSetupFunds(actor, mode))
    );
  }

  private async openContinuation(
    funding: FundedTransaction,
    actor: Actor,
    { storyId, passage, option }: ChooseInput,
  ): Promise<AdmittedStep> {
    const { tx } = funding;
    const kind = 'continuation';
    const mode = await this.access.readMode(tx, storyId);
    this.requireAdmissible({ mode });

    const configuration = await this.access.readConfiguration(tx, storyId);
    const stepId = randomUUID();
    const choice = { storyId, passage, option, actorId: actor.userId, stepId };
    await this.records.saveChoice(tx, choice, configuration);

    const newAttemptId = await this.admit(funding, actor, {
      storyId,
      stepId,
      number: 1,
      kind,
      mode,
    });
    return { stepId, newAttemptId };
  }

  /** SP-370: none for the latest setup of a story that has not begun, with the Story Prompt it had. */
  async findSetupRetryRefusal(
    tx: Tx,
    {
      storyId,
      setupNumber,
      configurationRevision,
    }: {
      readonly storyId: string;
      readonly setupNumber: number | null;
      readonly configurationRevision: number;
    },
  ): Promise<Refusal | undefined> {
    const written = await this.access.readConfiguration(
      tx,
      storyId,
      configurationRevision,
    );
    const current = await this.access.readConfiguration(tx, storyId);
    return setupRetryRefusal({
      number: setupNumber,
      latest: await this.records.findLatestSetupNumber(tx, storyId),
      begun: (await this.records.findOpeningStep(tx, storyId)) !== undefined,
      written: written.direction,
      current: current.direction,
    });
  }

  /** Asks whether a start's first step, a setup, could be opened on its route (SP-461). */
  private async checkSetupFunds(
    actor: Actor,
    mode: Mode,
  ): Promise<Result<StartOffer>> {
    const { source, provider, item } = this.toHeld('setup', mode);
    const refusal = await this.spending.findFundsRefusal(actor, {
      mode,
      purpose: STEP_PURPOSE,
      routes: [{ source, provider, item }],
    });
    return refusal ?? {};
  }

  /** Asked before anything is written, so that a refusal comes before any other work. */
  private requireAdmissible(request: AdmissionRequest): void {
    const refusal = admissionRefusal(this.settings, request);
    if (refusal !== undefined) {
      throw new Refused(refusal);
    }
  }

  /** Returns the attempt's id. The money comes first because the attempt's row refers to it. */
  private async admit(
    funding: FundedTransaction,
    actor: Actor,
    attempt: NewAttempt,
  ): Promise<string> {
    const { storyId, kind, mode } = attempt;
    const limits = this.settings.policy[kind][mode];
    const attemptId = randomUUID();
    const startDeadline = this.records.now().getTime() + limits.deadlineMs;
    const accountId = await this.spending.lockPayer(funding, actor);
    const held = this.toHeld(kind, mode);
    const operationId = await this.spending.openOperation(funding, {
      taskKey: `story-play:attempt:${attemptId}`,
      mode,
      accountId,
      actorId: actor.userId,
      allocations: [held],
      maxAttempts: limits.steps,
      // The operation outlives a late start by the time the work may take (SP-110).
      deadline: new Date(startDeadline + limits.deadlineMs).toISOString(),
      purpose: STEP_PURPOSE,
      subjectId: storyId,
    });
    // The attempt's row refers to its turn, which has its id (SP-205).
    await this.turns.open(funding.tx, { scopeId: storyId, turnId: attemptId });
    await this.records.saveAttempt(funding.tx, {
      id: attemptId,
      storyId,
      stepId: attempt.stepId,
      number: attempt.number,
      actorId: actor.userId,
      operationId,
      capMicrousd: Number(held.maxMicrousd),
      startDeadline: new Date(startDeadline).toISOString(),
    });
    return attemptId;
  }

  /** What a step of this kind may cost at most: its cap, on the route of its mode (SP-202). */
  private toHeld(kind: StepKind, mode: Mode) {
    const cap = BigInt(this.settings.policy[kind][mode].cap);
    return toUsageAllocation(this.settings.routes, mode, cap);
  }
}
