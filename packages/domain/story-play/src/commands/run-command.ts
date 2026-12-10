import { z } from 'zod';
import type { Actor } from '@offscreen/document-collections';
import {
  financeTransaction,
  lockActorAndPayer,
  type FinanceLock,
} from '@offscreen/usage/composition';
import type { Db, Tx } from '@offscreen/db';
import { lockContentScopeShared } from '../content/locks.js';
import {
  decisionRequestSchema,
  openingStartRequestSchema,
  quoteTokenSchema,
  retryRequestSchema,
} from '../schemas/commands.js';
import { type StoryPlayAuthorityByTransport } from '../execution/story-authority.js';
import { readStoryExecutionMode } from './story-execution-mode.js';
import { currentTerms, requireLiveQuote } from './consent.js';
import {
  currentPlayer,
  eligibleAdmission,
  lockStoryAndCheckReadAccess,
} from './eligibility.js';
import { createFundedAdmission, type CommandContext } from './funding.js';
import type { PreparedIntent } from './intent.js';
import type { QuoteKeyRing } from './quote-token.js';
import {
  commandPhase,
  commandSelectionDigest,
  type CommandTuple,
} from './quotes.js';
import {
  commandIntent,
  findCommand,
  insertCommand,
  lockCommandKey,
  sameCommandIntent,
} from './receipts.js';
import {
  eligibilityRefusalCode,
  refuse,
  type Refused,
  type Unknown,
} from './refusals.js';
import { admitRetryAttempt, type RetryTarget } from './retry.js';
import { requireReadCommitted, runFundedAdmission } from './transaction.js';

/*
 * The finance-first commands on an existing story (shared contracts section 2.3). Lock order: finance lock, actor and payer, command key, story root, shared
 * content scope lock, grant and policy, Story Play rows.
 */

export interface CommandDeps {
  readonly authority: StoryPlayAuthorityByTransport;
  readonly keys: QuoteKeyRing;
  /** Best effort, after a committed admission only. */
  readonly hints?:
    { storyChanged(storyId: string): void | Promise<void> } | undefined;
  /** Replaced only by tests. */
  readonly financeTransaction?: typeof financeTransaction;
}

export type CommandResult =
  | {
      readonly status: 'admitted' | 'replayed';
      readonly storyId: string;
      readonly admissionId: string;
      readonly attemptId: string | null;
    }
  | Refused
  | Unknown;

/** The fields every command submits besides its tuple; `operationId` is the command key. */
const commandFields = {
  storyId: z.uuid(),
  operationId: z.string().min(1).max(128),
  quoteToken: quoteTokenSchema,
};

/** A command on an existing story: its purpose and tuple, and who submits it under which key. */
export type StoryCommand = CommandTuple & {
  readonly actor: Actor;
  readonly storyId: string;
  readonly operationId: string;
  readonly quoteToken: string;
};

const invalidInput: Refused = { status: 'refused', code: 'invalid_input' };

/** A parsed request as a command: the fields besides story, key and quote are its tuple. */
const storyCommand = <
  P extends StoryCommand['purpose'],
  T extends { storyId: string; operationId: string; quoteToken: string },
>(
  purpose: P,
  actor: Actor,
  { storyId, operationId, quoteToken, ...tuple }: T,
) => ({ purpose, tuple, actor, storyId, operationId, quoteToken });

const decisionInputSchema = z.strictObject({
  ...commandFields,
  ...decisionRequestSchema.shape,
});

const openingStartInputSchema = z.strictObject({
  ...commandFields,
  ...openingStartRequestSchema.shape,
});

const retryInputSchema = z.strictObject({
  ...commandFields,
  ...retryRequestSchema.shape,
});

/** Chooses one offered intention of the playable head. */
export async function admitDecision(
  db: Db,
  deps: CommandDeps,
  actor: Actor,
  request: unknown,
): Promise<CommandResult> {
  const parsed = decisionInputSchema.safeParse(request);
  return parsed.success
    ? acceptStoryCommand(db, deps, storyCommand('decision', actor, parsed.data))
    : invalidInput;
}

/**
 * Starts the opening of a foundation that is held or blocked, under a fresh quote. A loser
 * of the one opening slot is refused before any Usage call.
 */
export async function admitOpeningStart(
  db: Db,
  deps: CommandDeps,
  actor: Actor,
  request: unknown,
): Promise<CommandResult> {
  const parsed = openingStartInputSchema.safeParse(request);
  return parsed.success
    ? acceptStoryCommand(
        db,
        deps,
        storyCommand('opening-start', actor, parsed.data),
      )
    : invalidInput;
}

/** A new attempt of the same admission after a known, cleared failure. Never automatic. */
export async function admitRetry(
  db: Db,
  deps: CommandDeps,
  actor: Actor,
  request: unknown,
): Promise<CommandResult> {
  const parsed = retryInputSchema.safeParse(request);
  return parsed.success
    ? acceptStoryCommand(db, deps, storyCommand('retry', actor, parsed.data))
    : invalidInput;
}

/** One command on an existing story, or the replay of its receipt. */
async function acceptStoryCommand(
  db: Db,
  deps: CommandDeps,
  command: StoryCommand,
): Promise<CommandResult> {
  const { storyId, operationId } = command;
  const userId = command.actor.userId;
  const intent = await commandIntent(command);
  if (!intent) {
    return { status: 'refused', code: 'quote_invalid' };
  }

  const result = await runFundedAdmission(
    db,
    deps.financeTransaction ?? financeTransaction,
    async (tx, fin): Promise<CommandResult> => {
      await requireReadCommitted(tx);
      // A refused payer is acted on only after the replay.
      const payer = await lockActorAndPayer(tx, fin, userId);
      await lockCommandKey(tx, userId, operationId);
      if (!(await lockStoryAndCheckReadAccess(tx, storyId, userId))) {
        return refuse('not_available');
      }
      const receipt = await findCommand(tx, userId, operationId);
      if (receipt) {
        if (!sameCommandIntent(receipt, intent)) {
          return refuse('operation_conflict');
        }
        const { admissionId, attemptId } = receipt;
        return { status: 'replayed', storyId, admissionId, attemptId };
      }
      return admitNewCommand({ tx, fin, payer, intent }, deps, command);
    },
  );
  if (result.status === 'admitted') {
    try {
      await deps.hints?.storyChanged(storyId);
    } catch {
      // The admission is committed; a lost hint must not change its result.
    }
  }
  return result;
}

/**
 * A command without a receipt, under the story root lock: current participant and fixed
 * execution mode, the phase it pays for, its live quote and payer, then its admission and
 * receipt.
 */
async function admitNewCommand(
  held: {
    readonly tx: Tx;
    readonly fin: FinanceLock;
    readonly payer: Awaited<ReturnType<typeof lockActorAndPayer>>;
    readonly intent: PreparedIntent;
  },
  deps: CommandDeps,
  command: StoryCommand,
): Promise<CommandResult> {
  const { tx, fin, payer, intent } = held;
  const { purpose, storyId, operationId, actor } = command;
  const participant = await currentPlayer(tx, storyId, actor.userId);
  if (!participant) {
    return refuse('not_available');
  }
  const storyMode = await readStoryExecutionMode(tx, storyId);
  if (storyMode === undefined) {
    return refuse('not_available');
  }
  const policy = deps.authority[storyMode];
  if (policy === undefined) {
    return refuse('execution_mode_unavailable');
  }
  // A missing or foreign retry target is refused before the quote.
  const priced = await commandPhase(tx, storyId, command);
  if (!priced) {
    return refuse('retry_not_eligible');
  }
  await requireLiveQuote(tx, deps.keys, command.quoteToken, {
    actorId: actor.userId,
    commandKey: operationId,
    purpose,
    selectionDigest: commandSelectionDigest(storyId, command),
    terms: currentTerms(policy, [priced.phase]),
  });
  if (payer.status === 'denied') {
    return refuse(payer.reason);
  }
  await lockContentScopeShared(tx, storyId);
  const funded = {
    tx,
    fin,
    memberId: participant.memberId,
    accountId: payer.accountId,
    actorId: actor.userId,
    intent: intent.intent,
    policy,
  };
  const admitted = await admitByPurpose(funded, command, priced.retryTarget);
  await insertCommand(tx, {
    actorUserId: actor.userId,
    commandKey: operationId,
    kind: purpose,
    intent: intent.intent,
    intentDigest: intent.intentDigest,
    storyId,
    ...admitted,
  });
  return { status: 'admitted', storyId, ...admitted };
}

/** The command's own checks and writes, by purpose. Refusals throw before any write. */
async function admitByPurpose(
  funded: CommandContext & { readonly actorId: string },
  command: StoryCommand,
  retryTarget: RetryTarget | undefined,
): Promise<{ admissionId: string; attemptId: string }> {
  if (command.purpose === 'retry') {
    if (!retryTarget) {
      throw new Error('retry admitted without its target');
    }
    return admitRetryAttempt(funded, retryTarget);
  }
  const eligible = await eligibleAdmission(funded.tx, command.storyId, command);
  if (eligible.refusal) {
    return refuse(eligibilityRefusalCode(eligible.refusal));
  }
  return createFundedAdmission(funded, {
    storyId: command.storyId,
    admission: eligible.admission,
  });
}
