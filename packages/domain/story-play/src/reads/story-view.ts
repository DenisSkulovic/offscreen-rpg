import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import {
  readCurrentParticipant,
  type CurrentParticipant,
} from '@offscreen/stories';
import { story } from '@offscreen/stories/db';
import { UNTITLED_STORY_TITLE } from '@offscreen/stories/schemas';
import { z } from 'zod';
import type { Db, Tx } from '@offscreen/db';
import {
  decisionEligibility,
  openingStartEligibility,
  readHead,
  type Head,
} from '../commands/eligibility.js';
import {
  clearedRetry,
  operationState,
  retryCandidate,
} from '../commands/status.js';
import { storyPlayCommand, storyPublication } from '../db/tables/index.js';
import {
  playerPhaseOf,
  readStoryStates,
  type StoryState,
} from '../progress/player-phase.js';
import type { StoryView } from '../schemas/stories.js';
import { offeredIntentionsSchema } from '../publication/proposal.js';
import { openStory } from './publications.js';

const defined = <T>(value: T | undefined, message: string): T => {
  if (value === undefined) {
    throw new Error(message);
  }
  return value;
};

const acceptedOptionLabel = (
  state: StoryState,
  head: Head | undefined,
): string | undefined => {
  if (state.chosenOptionOrdinal === null) {
    return undefined;
  }
  return offeredIntentionsSchema.parse(head?.offeredIntentions)[
    state.chosenOptionOrdinal
  ]?.label;
};

/** The actor's own command that admitted the unpublished latest attempt, if any. */
async function activeOperation(
  tx: Tx,
  userId: string,
  state: StoryState | undefined,
  head: Head | undefined,
): Promise<StoryView['activeOperation']> {
  if (!state?.attemptId || !state.status || state.publicationId !== null) {
    return null;
  }
  const receipts = await tx
    .select({
      operationId: storyPlayCommand.commandKey,
      kind: storyPlayCommand.kind,
    })
    .from(storyPlayCommand)
    .where(
      and(
        eq(storyPlayCommand.actorUserId, userId),
        eq(storyPlayCommand.attemptId, state.attemptId),
      ),
    );
  // A launch has its own status read.
  const receipt = receipts.find(({ kind }) => kind !== 'launch');
  if (!receipt) {
    return null;
  }
  const startState = state.startState;
  if (startState === null) {
    return null;
  }
  const label = acceptedOptionLabel(state, head);
  return {
    operationId: receipt.operationId,
    admissionId: state.admissionId,
    attemptId: state.attemptId,
    state: operationState({
      status: state.status,
      startState,
    }),
    ...(label !== undefined && { acceptedOptionLabel: label }),
  };
}

/** Choose or review the opening cost, by the predicates the commands check. */
async function headActions(
  tx: Tx,
  storyId: string,
  participant: CurrentParticipant,
  head: Head | undefined,
): Promise<StoryView['actions']> {
  if (!participant.canPlay || !head) {
    return {};
  }
  if (head.kind === 'foundation') {
    const { refusal } = await openingStartEligibility(tx, storyId);
    return refusal
      ? {}
      : { reviewOpeningCost: { expectedFoundationId: head.id } };
  }
  const { refusal } = await decisionEligibility(tx, storyId, head.id, 0);
  return refusal ? {} : { choose: { expectedPublicationId: head.id } };
}

/** The retry offer of the latest unpublished attempt, if there is one. */
const retryOffer = (state: StoryState | undefined, canPlay: boolean) =>
  state?.attemptId && state.publicationId === null && state.status !== null
    ? retryCandidate(
        { id: state.admissionId, purpose: state.purpose },
        {
          id: state.attemptId,
          status: state.status,
          usageOperationId: state.usageOperationId,
        },
        canPlay,
      )
    : undefined;

const versionOf = (view: Omit<StoryView, 'version'>): string =>
  createHash('sha256').update(JSON.stringify(view)).digest('hex');

/**
 * `GET /stories/:storyId`. One REPEATABLE READ snapshot, authority first, so a foreign and a
 * missing story give the same `AuthorityDenied`. A head body that cannot be served throws
 * `StoryReadRefusal`. Authority is that of the snapshot, without a row lock: a lock would
 * turn a concurrent member write into a serialization failure. The retry offer alone is cleared afterwards, because the finance lock is
 * first in the lock order.
 */
export async function readStoryView(
  db: Db,
  actor: Actor,
  input: { storyId: string },
): Promise<StoryView> {
  const storyId = z.uuid().parse(input.storyId);
  const { userId } = actor;
  const snapshot = await db.transaction(
    async (tx) => {
      const participant = await readCurrentParticipant(tx, {
        storyId,
        userId,
        capability: 'read',
      });
      const [root] = await tx
        .select({ title: story.title })
        .from(story)
        .where(eq(story.id, storyId));
      const head = await readHead(tx, storyId);
      let publication: StoryView['publication'] = null;
      if (head?.kind === 'passage') {
        const read = await openStory(
          tx,
          storyId,
          userId,
          readCurrentParticipant,
        );
        const [row] = await tx
          .select()
          .from(storyPublication)
          .where(eq(storyPublication.id, head.id));
        publication = await read(defined(row, 'story publication missing'));
      }
      const state = (await readStoryStates(tx, [storyId])).get(storyId);
      const title = defined(root, 'story missing').title;
      return {
        view: {
          storyId,
          title: title.trim() === '' ? UNTITLED_STORY_TITLE : title,
          phase: playerPhaseOf(state),
          publication,
          activeOperation: await activeOperation(tx, userId, state, head),
          actions: await headActions(tx, storyId, participant, head),
        },
        retry: retryOffer(state, participant.canPlay),
      };
    },
    { isolationLevel: 'repeatable read' },
  );
  const retry = await clearedRetry(db, userId, snapshot.retry);
  const view = retry
    ? { ...snapshot.view, actions: { ...snapshot.view.actions, retry } }
    : snapshot.view;
  return { ...view, version: versionOf(view) };
}
