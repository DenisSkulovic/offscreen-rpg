// Stubs of what judging and publishing a proposal read and write, shared by their specifications.
import { scriptedDatabase } from '@offscreen/db/testing';
import { createTextStore } from '@offscreen/text-versioning/store';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type { StepRow } from '../../src/attempts/attempt.types.js';
import type { LibraryService } from '../../src/library/library.service.js';
import type { LiveDocument } from '../../src/library/library.types.js';
import { PASSAGE_UNITS } from '../../src/schemas/proposal.schema.js';
import type { LibraryCommitService } from '../../src/writing/publication/library-commit.service.js';
import type { PublicationRepository } from '../../src/writing/publication/publication.repository.js';
import type { PublicationService } from '../../src/writing/publication/publication.service.js';
import type { SubmissionCheckService } from '../../src/writing/publication/submission-check.service.js';
import {
  ATTEMPT,
  NOW,
  OPERATION,
  STORY,
  USER,
} from './illustration-fixtures.js';
import type { WorkspaceService } from '../../src/writing/turn/workspace/workspace.service.js';

const texts = createTextStore();
export const LIBRARY = '00000000-0000-4000-8000-0000000000a4';

export const proposal = {
  title: 'Night',
  passage: { text: 'The tide turns.' },
  options: [{ label: 'Wait' }, { label: 'Go' }],
  publish: [],
  remove: [],
  atHand: [],
};

export const sealedRow = (over: Partial<StepRow['attempt']> = {}): StepRow => ({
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
    createdAt: NOW.toISOString(),
  },
});

export type Managed = ConstructorParameters<typeof SubmissionCheckService>[4] &
  ConstructorParameters<typeof LibraryCommitService>[2];
type Access = ConstructorParameters<typeof SubmissionCheckService>[5];

export interface Case {
  /** The paths the step's workspace holds. */
  readonly held?: readonly string[];
  /** The text of a workspace file, by its path; any other is over the passage bound. */
  readonly texts?: ReadonlyMap<string, string>;
  readonly row?: StepRow;
  readonly locked?: StepRow;
  readonly erased?: boolean;
  readonly spoilers?: number;
  readonly files?: Error;
  readonly fileState?: 'erased' | 'missing' | 'corrupt' | 'present';
  readonly noRevision?: boolean;
  readonly noStory?: boolean;
  readonly publishedGone?: boolean;
  readonly live?: Map<string, LiveDocument>;
  readonly commit?: Awaited<ReturnType<Managed['commitEdition']>>;
  readonly undeliverable?: Error;
  readonly libraryText?: string;
}

/** What the check and the publication are given. */
export function stubbed(given: Case = {}) {
  const saved: unknown[] = [];
  const classed: unknown[] = [];
  const committed: unknown[] = [];
  /** How often the story's captured configuration was read (SP-234). */
  const captured = { count: 0 };
  const row = given.row ?? sealedRow();
  const { db } = scriptedDatabase();
  const records: Pick<PublicationRepository, keyof PublicationRepository> = {
    findSealed: () => Promise.resolve(row),
    savePassage: (_tx, passage) => {
      saved.push(passage);
      return Promise.resolve();
    },
    findPassage: (_tx: unknown, _storyId: string, number: number) =>
      Promise.resolve(
        number === 1
          ? { number: 1, title: 'Night', textId: 'published' }
          : undefined,
      ),
  };
  const classes: ConstructorParameters<typeof SubmissionCheckService>[0] &
    ConstructorParameters<typeof LibraryCommitService>[1] = {
    countSpoilers: () => Promise.resolve(given.spoilers ?? 0),
    saveDocumentClasses: (_tx, created) =>
      Promise.resolve(void classed.push(...created)),
  };
  const store: ConstructorParameters<typeof PublicationService>[2] &
    Pick<TextStoreService, 'readTexts'> = {
    prepareText: (content: string) => texts.prepareText(content),
    isScopeErased: () => Promise.resolve(given.erased ?? false),
    putText: () => Promise.resolve('passage-text'),
    // Of a published passage; `readTexts` is the submission check's read of a sealed file.
    readText: () => Promise.resolve(given.publishedGone ? undefined : 'Fog.'),
    readTexts: (_tx: unknown, _storyId: string, ids: readonly string[]) => {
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
    readLibraryId: () => Promise.resolve(given.noStory ? undefined : LIBRARY),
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
  const library: Pick<LibraryService, 'listLive' | 'readText'> = {
    listLive: () => Promise.resolve(given.live ?? new Map()),
    readText: () => Promise.resolve(given.libraryText ?? ''),
  };
  return {
    saved,
    classed,
    committed,
    captured,
    row,
    db,
    records,
    classes,
    store,
    managed,
    access,
    workspace,
    library,
  };
}
