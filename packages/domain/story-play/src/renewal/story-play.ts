import { choose, type Chosen } from './commands/choose.js';
import { readStart, type StartState } from './commands/read-start.js';
import { retry, type Retried } from './commands/retry.js';
import type { Actor, Result, StoryPlayConfig } from './commands/shared.js';
import { listPassages, readPassage } from './reads/passages.js';
import type { Page, Passage, PassageSummary } from './reads/passages.js';
import {
  readLibrary,
  readLibraryDocument,
  readLibraryHistory,
  type LibraryDocument,
  type LibraryEntry,
} from './reads/library.js';
import {
  listStories,
  readStory,
  type StorySummary,
  type StoryView,
} from './reads/story.js';
import { start, type Started } from './commands/start.js';

export type { StoryPlayConfig } from './commands/shared.js';

/** The commands of the renewed Story Play; the reads and progress join it with their issues. */
export interface StoryPlay {
  start(actor: Actor, input: unknown): Promise<Result<Started>>;
  readStart(actor: Actor, clientKey: string): Promise<StartState>;
  choose(actor: Actor, input: unknown): Promise<Result<Chosen>>;
  retry(actor: Actor, input: unknown): Promise<Result<Retried>>;
  readStory(actor: Actor, storyId: string): Promise<Result<StoryView>>;
  listStories(actor: Actor, cursor?: string): Promise<Page<StorySummary>>;
  listPassages(
    actor: Actor,
    storyId: string,
    before?: string,
  ): Promise<Result<Page<PassageSummary>>>;
  readPassage(
    actor: Actor,
    storyId: string,
    number: number,
  ): Promise<Result<Passage>>;
  readLibrary(
    actor: Actor,
    storyId: string,
    number: number,
    cursor?: string,
  ): Promise<Result<Page<LibraryEntry>>>;
  readLibraryDocument(
    actor: Actor,
    storyId: string,
    number: number,
    documentId: string,
    version?: number,
  ): Promise<Result<LibraryDocument>>;
  readLibraryHistory(
    actor: Actor,
    storyId: string,
    number: number,
    documentId: string,
  ): Promise<Result<readonly { version: number; passage: number }[]>>;
}

/** Only the user id of an actor is used; anything else on the object is not Story Play's. */
const who = (actor: Actor): Actor => ({ userId: actor.userId });

export function createStoryPlay(config: StoryPlayConfig): StoryPlay {
  return {
    start: (actor, input) => start(config, who(actor), input),
    readStart: (actor, clientKey) => readStart(config, who(actor), clientKey),
    choose: (actor, input) => choose(config, who(actor), input),
    retry: (actor, input) => retry(config, who(actor), input),
    readStory: (actor, id) =>
      config.db.transaction((tx) => readStory(tx, config, who(actor), id)),
    listStories: (actor, cursor) =>
      config.db.transaction((tx) =>
        listStories(tx, config, who(actor), cursor),
      ),
    listPassages: (actor, id, before) =>
      config.db.transaction((tx) => listPassages(tx, who(actor), id, before)),
    readPassage: (actor, id, n) =>
      config.db.transaction((tx) => readPassage(tx, who(actor), id, n)),
    readLibrary: (actor, id, n, cursor) =>
      config.db.transaction((tx) => readLibrary(tx, who(actor), id, n, cursor)),
    readLibraryDocument: (actor, id, n, doc, version) =>
      config.db.transaction((tx) =>
        readLibraryDocument(tx, who(actor), id, n, doc, version),
      ),
    readLibraryHistory: (actor, id, n, doc) =>
      config.db.transaction((tx) =>
        readLibraryHistory(tx, who(actor), id, n, doc),
      ),
  };
}
