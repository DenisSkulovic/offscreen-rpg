import { desc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  storyPlayAdmission,
  storyPlayAttempt,
  storyPublication,
  type AdmissionPurpose,
  type AttemptStatus,
} from '../db/tables/index.js';
import type { PlayerPhase } from '../schemas/progress.js';

export interface PlayerSnapshot {
  readonly phase: PlayerPhase;
  /** Changes whenever the owner view changes; compared on the heartbeat and never sent. */
  readonly revision: string;
}

/**
 * The safe projection of public owner state. The stream authorizes the reader in the same
 * transaction before calling it.
 */
export type ReadPlayerPhase = (
  tx: Tx,
  storyId: string,
) => Promise<PlayerSnapshot>;

/** The story's latest admission, its latest attempt and its publication. */
export interface StoryState {
  readonly storyId: string;
  readonly admissionId: string;
  readonly purpose: AdmissionPurpose;
  readonly openingPolicy: string | null;
  readonly openingBlock: string | null;
  readonly chosenOptionOrdinal: number | null;
  readonly attemptId: string | null;
  readonly status: AttemptStatus | null;
  readonly startState: string | null;
  readonly usageOperationId: string | null;
  readonly publicationId: string | null;
}

/**
 * No joined state shows research, so `researching` is never projected. No admission reads as
 * `preparing`.
 */
export function playerPhaseOf(state: StoryState | undefined): PlayerPhase {
  if (!state) {
    return 'preparing';
  }
  if (state.publicationId !== null) {
    if (state.purpose !== 'initialization') {
      return 'completed';
    }
    // The foundation alone: the opening follows unless it is held or blocked.
    return state.openingPolicy === 'hold' || state.openingBlock !== null
      ? 'held'
      : 'preparing';
  }
  switch (state.status) {
    case 'held':
      return 'held';
    case 'failed_known':
      return 'failed';
    case 'sealed':
      return 'awaiting_publication';
    case 'running':
      return state.startState === 'pending' ||
        state.purpose === 'initialization'
        ? 'preparing'
        : 'writing';
    case 'published':
    case null:
      return 'preparing';
    default:
      return 'preparing';
  }
}

/** Whether the story has a passage: a continuation is based on one. */
export const hasFirstPassage = (state: StoryState | undefined): boolean =>
  state !== undefined &&
  (state.purpose === 'continuation' ||
    (state.purpose !== 'initialization' && state.publicationId !== null));

/** One statement, so each story's row is coherent at any isolation level. */
export async function readStoryStates(
  tx: Tx,
  storyIds: readonly string[],
): Promise<Map<string, StoryState>> {
  if (storyIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .selectDistinctOn([storyPlayAdmission.storyId], {
      storyId: storyPlayAdmission.storyId,
      admissionId: storyPlayAdmission.id,
      purpose: storyPlayAdmission.purpose,
      openingPolicy: storyPlayAdmission.openingPolicy,
      openingBlock: storyPlayAdmission.openingBlock,
      chosenOptionOrdinal: storyPlayAdmission.chosenOptionOrdinal,
      attemptId: storyPlayAttempt.id,
      status: storyPlayAttempt.status,
      startState: storyPlayAttempt.startState,
      usageOperationId: storyPlayAttempt.usageOperationId,
      publicationId: storyPublication.id,
    })
    .from(storyPlayAdmission)
    .leftJoin(
      storyPlayAttempt,
      eq(storyPlayAttempt.admissionId, storyPlayAdmission.id),
    )
    .leftJoin(
      storyPublication,
      eq(storyPublication.admissionId, storyPlayAdmission.id),
    )
    .where(inArray(storyPlayAdmission.storyId, [...storyIds]))
    .orderBy(
      storyPlayAdmission.storyId,
      desc(storyPlayAdmission.baseSequence),
      desc(storyPlayAttempt.ordinal),
    );
  return new Map(rows.map((row) => [row.storyId, row]));
}

export const readPlayerPhase: ReadPlayerPhase = async (tx, storyId) => {
  const state = (await readStoryStates(tx, [storyId])).get(storyId);
  return {
    phase: playerPhaseOf(state),
    revision: [
      state?.admissionId,
      state?.attemptId,
      state?.status,
      state?.startState,
      state?.openingBlock,
      state?.publicationId,
    ].join('|'),
  };
};
