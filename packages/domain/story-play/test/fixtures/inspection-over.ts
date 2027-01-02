import { ParticipantService } from '../../src/story/participant.service.js';
import { openAccounts } from './open-accounts.js';
import assert from 'node:assert/strict';
import { StorySettingRepository } from '../../src/story/story-setting.repository.js';
import { createStoryServices } from '@offscreen/stories';
import { createTextStore } from '@offscreen/text-versioning/store';
import { StoryAccessService } from '../../src/story/story-access.service.js';
import { InspectionRepository } from '../../src/watching/inspection/inspection.repository.js';
import { InspectionService } from '../../src/watching/inspection/inspection.service.js';
import type { PublishedChanges } from '../../src/watching/inspection/inspection.types.js';
import { configOver, spendingOver } from './illustration-config.js';
import { STORY, USER, serverOf, storyUsage } from './illustration-fixtures.js';

export const developer = { userId: USER };

export interface Given {
  /** What the read check answers, one read at a time. */
  readonly mayRead?: () => Promise<boolean>;
  /** Whether the story is erased, one question at a time. */
  readonly isErased?: () => Promise<boolean>;
  /** What recording a disclosure answers, one record at a time. */
  readonly saveAudit?: () => Promise<void>;
  readonly allowlist?: readonly string[];
  readonly passage?: boolean;
  readonly libraryId?: string;
  readonly changes?: () => Promise<PublishedChanges | undefined>;
}

/** Inspection of a story that may be inspected, over stubbed records and Library. */
export function inspectionOver(given: Given = {}) {
  const { db } = serverOf({});
  const { stories, members, captures, receipts } = createStoryServices();
  const access = Object.assign(
    new StoryAccessService(
      db,
      stories,
      new ParticipantService(members, openAccounts),
      captures,
      receipts,
      new StorySettingRepository(),
    ),
    {
      mayRead: given.mayRead ?? (() => Promise.resolve(true)),
      readLibraryId: () => Promise.resolve(given.libraryId),
      findSetting: () =>
        Promise.resolve({ mode: 'scripted' as const, inspect: true }),
    },
  );
  const audited: string[] = [];
  const records = Object.assign(new InspectionRepository(db), {
    saveAudit: ({ subject }: { subject: string }) => {
      audited.push(subject);
      return given.saveAudit?.() ?? Promise.resolve();
    },
    findAttemptStory: (attemptId: string) =>
      Promise.resolve(attemptId === 'gone' ? undefined : STORY),
    findPassageEdition: () =>
      Promise.resolve(given.passage ? { edition: 4 } : undefined),
  });
  const asked: unknown[] = [];
  const inspection = new InspectionService(
    access,
    records,
    Object.assign(createTextStore(), {
      isScopeErased: given.isErased ?? (() => Promise.resolve(false)),
    }),
    spendingOver({
      ...configOver(db).config,
      usage: storyUsage().services,
    }),
    {
      readChanges: (_tx, ref, cursor) => {
        asked.push([ref, cursor]);
        return given.changes?.() ?? Promise.resolve({ items: [] });
      },
      listLive: () => Promise.resolve(new Map()),
    },
    given.allowlist ?? [USER],
  );
  return { inspection, audited, asked };
}

/** One attempt's preview stream, or the story's events once `ready` was read. */
export async function previewOf(
  inspection: InspectionService,
  attemptId: string,
  signal: AbortSignal,
) {
  const opened = await inspection.preview(developer, attemptId, signal);
  assert.ok(!('refused' in opened));
  return iterate(opened);
}

export const iterate = <T>(feed: AsyncIterable<T>) =>
  feed[Symbol.asyncIterator]();
