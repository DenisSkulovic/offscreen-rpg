// Stubs of what judging and publishing a proposal read and write, shared by their specifications.
import {
  createLibraryServices,
  type LibraryReadingService,
  type LiveDocument,
} from '@offscreen/library';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { DocumentCollectionServices } from '@offscreen/document-collections';
import type { StoryAccessService } from '../../src/story/story-access.service.js';
import { createTextStore } from '@offscreen/text-versioning/store';
import type { StepRow } from '../../src/attempts/attempt.types.js';
import { PASSAGE_UNITS } from '../../src/schemas/proposal.schema.js';
import { createIllustrationServices } from '@offscreen/illustrations';
import { fakeUsage } from '@offscreen/usage/testing';
import { fakeJobs } from './illustration-service-fixtures.js';
import { libraryOver } from './library-documents.js';
import type { PublicationRepository } from '../../src/writing/publication/publication.repository.js';
import type { PublishedPassageRepository } from '../../src/writing/publication/published-passage.repository.js';
import type { PublishedPassageService } from '../../src/writing/publication/published-passage.service.js';
import {
  ATTEMPT,
  NOW,
  OPERATION,
  STORY,
  USER,
} from './illustration-fixtures.js';
import type { WorkspaceService } from '../../src/writing/turn/workspace/workspace.service.js';

const texts = createTextStore();
type Offers = Pick<
  ReturnType<typeof createIllustrationServices>['offers'],
  'read' | 'save'
>;
/** The reading of offers asks nothing of a database, of money or of a job. */
const reading = createIllustrationServices({
  db: scriptedDatabase().db,
  clock: () => NOW,
  operations: fakeUsage().services.operations,
  imageJobs: fakeJobs(),
  routes: {},
}).offers;

export const LIBRARY = '00000000-0000-4000-8000-0000000000a4';

export const proposal = {
  title: 'Night',
  passage: { text: 'The tide turns.' },
  options: [{ label: 'Wait' }, { label: 'Go' }],
  publish: [],
  remove: [],
  atHand: [],
};

export const sealedRow = (
  over: Partial<StepRow['attempt']> = {},
  step: Partial<StepRow['step']> = {},
): StepRow => ({
  attempt: {
    id: ATTEMPT,
    storyId: STORY,
    stepId: 'step',
    number: 1,
    state: 'sealed',
    actorId: USER,
    operationId: OPERATION,
    executionRef: 'run-1',
    capMicrousd: 500,
    startDeadline: NOW.toISOString(),
    startedAt: NOW.toISOString(),
    cancelRequestedAt: null,
    failureReason: null,
    proposal,
    recoveryExaminedAt: NOW.toISOString(),
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...over,
  },
  step: {
    id: 'step',
    storyId: STORY,
    base: 0,
    kind: 'opening',
    configurationRevision: 1,
    capture: {
      libraryId: LIBRARY,
      profile: {
        profileId: 'profile',
        revision: 4,
        instructions: 'Narrate.',
        skillVersionIds: [],
      },
      direction: 'A lighthouse.',
      references: [],
    },
    publishedPassage: null,
    setupNumber: null,
    createdAt: NOW.toISOString(),
    ...step,
  },
});

export type Managed = Pick<
  DocumentCollectionServices['managed'],
  'readCurrentEdition' | 'commitEdition'
>;
type Access = Pick<
  StoryAccessService,
  'inTransaction' | 'readConfiguration' | 'readStoryLibrary'
>;

export interface Case {
  /** The paths the step's workspace holds. */
  readonly held?: readonly string[];
  /** The text of a workspace file, by its path; any other is over the passage bound. */
  readonly texts?: ReadonlyMap<string, string>;
  readonly row?: StepRow;
  readonly locked?: StepRow;
  readonly erased?: boolean;
  readonly files?: Error;
  readonly fileState?: 'erased' | 'missing' | 'corrupt' | 'present';
  readonly noRevision?: boolean;
  readonly noStory?: boolean;
  readonly publishedGone?: boolean;
  /** How many passages a search finds rows of, numbered from 1. */
  readonly publishedCount?: number;
  readonly live?: Map<string, LiveDocument>;
  readonly commit?: Awaited<ReturnType<Managed['commitEdition']>>;
  readonly undeliverable?: Error;
  readonly libraryText?: string;
  /** The Library's texts by path, where the path matters; any other path has none. */
  readonly libraryTexts?: ReadonlyMap<string, string>;
}

/** What the check and the publication are given. */
export function stubbed(given: Case = {}) {
  const saved: unknown[] = [];
  const committed: unknown[] = [];
  const savedSetups: unknown[] = [];
  /** How often the story's captured configuration was read (SP-234). */
  const captured = { count: 0 };
  /** What was saved of a passage's offers. */
  const offered: unknown[] = [];
  // Illustrations' own reading; nothing is stored.
  const offers: Offers = {
    read: (pictures, paragraphs) => reading.read(pictures, paragraphs),
    save: (_tx, at, pictures) => {
      offered.push({ ...at, pictures });
      return Promise.resolve();
    },
  };
  /** The groups of passages a search asked for: story, number below and how many. */
  const asked: unknown[] = [];
  const row = given.row ?? sealedRow();
  const { db } = scriptedDatabase();
  const records: Pick<PublicationRepository, keyof PublicationRepository> = {
    findSealed: () => Promise.resolve(row),
  };
  const passageRecords: Pick<
    PublishedPassageRepository,
    keyof PublishedPassageRepository
  > = {
    savePassage: (_tx, passage) => {
      saved.push(passage);
      return Promise.resolve();
    },
    saveSetup: (_tx, setup) => {
      savedSetups.push(setup);
      return Promise.resolve();
    },
    findPassage: (_tx: unknown, _storyId: string, number: number) =>
      Promise.resolve(
        number === 1
          ? { number: 1, title: 'Night', textId: 'published' }
          : undefined,
      ),
    findPassagesBefore: (_tx, storyId, before, limit) => {
      asked.push([storyId, before, limit]);
      const newest = Math.min(before - 1, given.publishedCount ?? 0);
      return Promise.resolve(
        Array.from({ length: Math.min(limit, newest) }, (_, i) => ({
          number: newest - i,
          title: '',
          textId: 'published',
        })),
      );
    },
  };
  const store: ConstructorParameters<typeof PublishedPassageService>[1] = {
    prepareText: (content: string) => texts.prepareText(content),
    isScopeErased: () => Promise.resolve(given.erased ?? false),
    putText: () => Promise.resolve('passage-text'),
    // Of a published passage; `readTexts` also reads the submission check's sealed files.
    readText: () => Promise.resolve(given.publishedGone ? undefined : 'Fog.'),
    readTexts: (_tx: unknown, _storyId: string, ids: readonly string[]) => {
      if (ids.every((id) => id === 'published')) {
        return Promise.resolve(
          ids.map((id) =>
            given.publishedGone
              ? { id, state: 'erased' as const }
              : { id, state: 'present' as const, text: 'Fog.' },
          ),
        );
      }
      if (given.files !== undefined) {
        return Promise.reject(given.files);
      }
      const state = given.fileState ?? 'present';
      return Promise.resolve(
        ids.map((id) => ({
          id,
          state,
          ...(state === 'present' && {
            text:
              given.texts?.get(id.slice('file '.length)) ??
              'x'.repeat(PASSAGE_UNITS + 1),
          }),
        })),
      );
    },
  };
  const workspace: Pick<WorkspaceService, 'listLive'> = {
    listLive: () =>
      Promise.resolve(
        given.noRevision
          ? []
          : (given.held ?? ['p.md']).map((path) => ({
              path,
              revision: 1,
              textId: `file ${path}`,
              byteLength: 1,
              createdAt: NOW,
            })),
      ),
  };
  const managed: Managed = {
    readCurrentEdition: () =>
      Promise.resolve({
        kind: 'ok',
        edition: 3,
        title: 'Library',
        createdAt: NOW.toISOString(),
      }),
    commitEdition: (_tx, manager, prepared) => {
      committed.push([manager, prepared]);
      return Promise.resolve(
        given.commit ?? { kind: 'no_op', edition: 3, replayed: false },
      );
    },
  };
  const access: Access = {
    inTransaction: (work) => db.transaction(work),
    readStoryLibrary: (_tx, storyId, actorId) =>
      given.noStory
        ? Promise.reject(new Error('story not found'))
        : Promise.resolve({
            libraryId: LIBRARY,
            manager: { scopeId: `story:${storyId}`, actorId },
          }),
    readConfiguration: () => {
      captured.count += 1;
      return Promise.resolve({
        storyId: STORY,
        configurationRevision: 1,
        storytellerPrompt: 'Narrate.',
        profile: {
          profileId: 'profile',
          revision: 4,
          revisionId: 'revision',
          body: 'The profile.',
          skillVersionIds: [],
        },
        libraryId: LIBRARY,
        direction: 'A lighthouse.',
        references: [],
      });
    },
  };
  const library: Pick<LibraryReadingService, 'readText'> = {
    readText: (_tx, _ref, path) =>
      Promise.resolve(
        given.libraryTexts === undefined
          ? (given.libraryText ?? '')
          : given.libraryTexts.get(path),
      ),
  };
  // The Library's own check and commit, over the documents and editions given here.
  const { changes } = createLibraryServices({
    reading: libraryOver(LIBRARY, given.live ?? new Map()),
    managed,
  });
  return {
    saved,
    savedSetups,
    committed,
    captured,
    asked,
    offers,
    offered,
    row,
    db,
    records,
    passageRecords,
    store,
    managed,
    access,
    workspace,
    library,
    changes,
  };
}
