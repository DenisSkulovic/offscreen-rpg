import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Actor } from '@offscreen/document-collections';
import { readCaptureForAdmission } from '@offscreen/stories';
import {
  financeTransaction,
  lockActorAndPayer,
  type FinanceLock,
} from '@offscreen/usage/composition';
import type { Db, Tx } from '@offscreen/db';
import { lockContentScopeShared } from '../content/locks.js';
import {
  quoteTokenSchema,
  type CommandQuoteRequest,
} from '../schemas/commands.js';
import { admissionCompositionDigest } from '../writing/composition-digest.js';
import type { WriterPurpose } from '../writing/policy.js';
import {
  resolveCommandAuthority,
  type StoryPlayAuthorityByTransport,
  type StoryPlayRuntimeContext,
} from '../execution/story-authority.js';
import type { StoryPlayAuthorityDeps } from '../writing/usage.js';
import { readStoryExecutionMode } from './story-execution-mode.js';
import {
  currentTerms,
  readUnverifiedQuoteTerms,
  requireLiveQuote,
} from './consent.js';
import { currentPlayer, lockStoryAndCheckReadAccess } from './eligibility.js';
import type { LivePermissionBinding } from '../execution/local-live-funding.js';
import { openAttemptOperation } from './funding.js';
import { prepareIntent, type JsonValue } from './intent.js';
import type { QuoteKeyRing } from './quote-token.js';
import { commandSelectionDigest } from './quotes.js';
import {
  findCommand,
  insertCommand,
  lockCommandKey,
  sameCommandIntent,
} from './receipts.js';
import {
  insertFundedAttempt,
  persistAdmission,
  type GeneratedAdmission,
} from './records.js';
import { refuse, type Refused, type Unknown } from './refusals.js';
import { requireReadCommitted, runFundedAdmission } from './transaction.js';

/*
 * The finance-first commands on an existing story (shared contracts section 2.3). Lock order: finance lock, actor and payer, command key, story root, shared
 * content scope lock, grant and policy, Story Play rows.
 */

export interface CommandDeps extends StoryPlayAuthorityDeps {
  readonly keys: QuoteKeyRing;
  readonly authority?: StoryPlayAuthorityByTransport | undefined;
  readonly storyRuntime?: StoryPlayRuntimeContext | undefined;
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
export const commandFields = {
  storyId: z.uuid(),
  operationId: z.string().min(1).max(128),
  quoteToken: quoteTokenSchema,
};

/** What the story root lock holder knows once the command is new and authorized. */
export interface CommandContext {
  readonly tx: Tx;
  readonly fin: FinanceLock;
  readonly memberId: string;
  readonly accountId: string;
  readonly intent: string;
  readonly authority: StoryPlayAuthorityDeps;
}

export interface CommandPlan {
  /** The one phase this command pays for. */
  readonly phase: WriterPurpose;
  /**
   * The command's own checks, then its operation envelope and rows. Refusals throw, before
   * any write.
   */
  readonly admit: (
    context: CommandContext,
  ) => Promise<{ admissionId: string; attemptId: string }>;
}

type CommandTuple = Parameters<typeof commandSelectionDigest>[1];

export type StoryCommand = CommandTuple & {
  readonly purpose: CommandQuoteRequest['purpose'];
  readonly actor: Actor;
  readonly storyId: string;
  readonly operationId: string;
  readonly quoteToken: string;
  /** Called under the story root lock, after the receipt lookup. */
  readonly plan: (
    tx: Tx,
    authority: StoryPlayAuthorityDeps,
  ) => Promise<CommandPlan>;
};

/** One command on an existing story, or the replay of its receipt. */
export async function acceptStoryCommand(
  db: Db,
  deps: CommandDeps,
  command: StoryCommand,
): Promise<CommandResult> {
  const { purpose, actor, storyId, operationId, quoteToken } = command;
  const userId = actor.userId;
  const terms = readUnverifiedQuoteTerms(quoteToken);
  if (!terms) {
    return { status: 'refused', code: 'quote_invalid' };
  }
  // Only what was submitted, so that a replay compares after any change of state.
  const intent = await prepareIntent({
    envelope: {
      v: 1,
      kind: purpose,
      actor: userId,
      storyId,
      tuple: command.tuple as JsonValue,
      quoteTokenDigest: terms.quoteTokenDigest,
      consent: terms.consent as JsonValue,
    },
    texts: {},
  });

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
      const participant = await currentPlayer(tx, storyId, userId);
      if (!participant) {
        return refuse('not_available');
      }
      const storyMode = await readStoryExecutionMode(tx, storyId);
      if (!storyMode.ok) {
        return refuse('not_available');
      }
      const authority = resolveCommandAuthority(deps, storyMode.mode);
      const plan = await command.plan(tx, authority);
      await requireLiveQuote(tx, deps.keys, quoteToken, {
        actorId: userId,
        commandKey: operationId,
        purpose,
        selectionDigest: commandSelectionDigest(storyId, command),
        terms: currentTerms(authority.policy, [plan.phase]),
      });
      if (payer.status === 'denied') {
        return refuse(payer.reason);
      }
      await lockContentScopeShared(tx, storyId);
      const { admissionId, attemptId } = await plan.admit({
        tx,
        fin,
        memberId: participant.memberId,
        accountId: payer.accountId,
        intent: intent.intent,
        authority,
      });
      await insertCommand(tx, {
        actorUserId: userId,
        commandKey: operationId,
        kind: purpose,
        intent: intent.intent,
        intentDigest: intent.intentDigest,
        storyId,
        admissionId,
        attemptId,
      });
      return { status: 'admitted', storyId, admissionId, attemptId };
    },
  );
  if (result.status === 'admitted') {
    await hintStoryChanged(deps, storyId);
  }
  return result;
}

async function hintStoryChanged(
  deps: CommandDeps,
  storyId: string,
): Promise<void> {
  try {
    await deps.hints?.storyChanged(storyId);
  } catch {
    // The admission is committed; a lost hint must not change its result.
  }
}

/**
 * A new generated admission and its first funded attempt. The envelope is opened before the
 * first Story Play write.
 */
export async function createFundedAdmission(
  _deps: StoryPlayAuthorityDeps,
  context: CommandContext & { readonly actorId: string },
  input: {
    readonly storyId: string;
    readonly admission: GeneratedAdmission;
    readonly livePermission?: LivePermissionBinding | undefined;
  },
): Promise<{ admissionId: string; attemptId: string }> {
  const { tx, fin, authority } = context;
  const { storyId, admission } = input;
  const { purpose } = admission;
  const attemptId = randomUUID();
  const usageOperationId = await openAttemptOperation(tx, fin, authority, {
    purpose,
    affordable: [purpose],
    attemptId,
    actorId: context.actorId,
    accountId: context.accountId,
    storyId,
    livePermission: input.livePermission,
  });
  const capture = await readCaptureForAdmission(tx, storyId);
  const admissionId = await persistAdmission(tx, {
    storyId,
    admission,
    memberId: context.memberId,
    configurationRevision: capture.configurationRevision,
    intent: context.intent,
    compositionDigest: admissionCompositionDigest(
      authority.policy,
      purpose,
      capture,
    ),
  });
  await insertFundedAttempt(tx, {
    attemptId,
    admissionId,
    ordinal: 1,
    usageOperationId,
  });
  return { admissionId, attemptId };
}
