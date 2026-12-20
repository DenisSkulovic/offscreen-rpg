import { choose, type Chosen } from './commands/choose.js';
import { readStart, type StartState } from './commands/read-start.js';
import {
  requestIllustration,
  type IllustrationRequested,
} from './commands/request-illustration.js';
import { retry, type Retried } from './commands/retry.js';
import type { Actor, Result, StoryPlayConfig } from './commands/shared.js';
import {
  readIllustration,
  type IllustrationImage,
} from './reads/illustration.js';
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
import { readStartOffer, type StartOffer } from './reads/start-offer.js';
import { start, type Started } from './commands/start.js';
import { eraseStory } from './progress/erase-story.js';
import { receiveNotices, type NoticeSource } from './progress/notices.js';
import {
  createSubscriptions,
  type ChangeNotice,
} from './progress/subscribe.js';

export type { StoryPlayConfig } from './commands/shared.js';

/** The renewed Story Play: commands, reads, progress and erasure. */
export interface StoryPlay {
  start(actor: Actor, input: unknown): Promise<Result<Started>>;
  readStart(actor: Actor, clientKey: string): Promise<StartState>;
  /** SP-200: the maximum a start would draw, before the first click. */
  readStartOffer(actor: Actor, mode: unknown): Promise<Result<StartOffer>>;
  choose(actor: Actor, input: unknown): Promise<Result<Chosen>>;
  retry(actor: Actor, input: unknown): Promise<Result<Retried>>;
  /** SP-206 to SP-210: asks for an illustration of a published passage. */
  requestIllustration(
    actor: Actor,
    input: unknown,
  ): Promise<Result<IllustrationRequested>>;
  /** SP-215: the stored image of a shown illustration; every other case is `not_found`. */
  readIllustration(
    actor: Actor,
    at: { storyId: string; passage: number },
  ): Promise<Result<IllustrationImage>>;
  readStory(actor: Actor, storyId: string): Promise<Result<StoryView>>;
  listStories(
    actor: Actor,
    cursor?: string,
  ): Promise<Result<Page<StorySummary>>>;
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
    at: { storyId: string; passage: number; cursor?: string },
  ): Promise<Result<Page<LibraryEntry>>>;
  readLibraryDocument(
    actor: Actor,
    at: {
      storyId: string;
      passage: number;
      documentId: string;
      versionId?: string;
    },
  ): Promise<Result<LibraryDocument>>;
  readLibraryHistory(
    actor: Actor,
    at: { storyId: string; passage: number; documentId: string },
  ): Promise<Result<readonly { versionId: string; passage: number }[]>>;
  /** Trusted operation, called by the story's erasure (SP-130, SP-131). */
  eraseStory(storyId: string): Promise<void>;
  /**
   * Starts this process's intake of notices published by other processes (SP-180); the API
   * composition calls it once. Resolves when subscribed; the result stops it.
   */
  receiveNotices(source: NoticeSource): Promise<() => Promise<void>>;
  subscribe(
    actor: Actor,
    storyId: string,
    signal: AbortSignal,
  ): Promise<Result<AsyncIterable<ChangeNotice>>>;
}

/** Only the user id of an actor is used; anything else on the object is not Story Play's. */
const who = (actor: Actor): Actor => ({ userId: actor.userId });

export function createStoryPlay(given: StoryPlayConfig): StoryPlay {
  const subscriptions = createSubscriptions(given.db);
  // Every notice reaches this process's subscribers first, then the configured sink (SP-180).
  const announce = (storyId: string): void => {
    subscriptions.announce(storyId);
    given.changes?.announce(storyId);
  };
  const announceAll = (): void => {
    subscriptions.announceAll();
    given.changes?.announceAll();
  };
  const config: StoryPlayConfig = {
    ...given,
    notify: (storyId) => {
      announce(storyId);
      return given.notify(storyId);
    },
  };
  return {
    receiveNotices: (source) => receiveNotices(source, announce, announceAll),
    subscribe: (actor, storyId, signal) =>
      subscriptions.subscribe(who(actor), storyId, signal),
    eraseStory: (storyId) => eraseStory(config, storyId),
    start: (actor, input) => start(config, who(actor), input),
    readStart: (actor, clientKey) => readStart(config, who(actor), clientKey),
    readStartOffer: (actor, mode) =>
      config.db.transaction((tx) =>
        readStartOffer(tx, config, who(actor), mode),
      ),
    choose: (actor, input) => choose(config, who(actor), input),
    retry: (actor, input) => retry(config, who(actor), input),
    requestIllustration: (actor, input) =>
      requestIllustration(config, who(actor), input),
    readIllustration: (actor, at) => readIllustration(config, who(actor), at),
    readStory: (actor, id) =>
      config.db.transaction((tx) => readStory(tx, config, who(actor), id)),
    listStories: (actor, cursor) =>
      config.db.transaction((tx) =>
        listStories(tx, config, who(actor), cursor),
      ),
    listPassages: (actor, id, before) =>
      config.db.transaction((tx) => listPassages(tx, who(actor), id, before)),
    readPassage: (actor, id, n) =>
      config.db.transaction((tx) =>
        readPassage(tx, config, who(actor), { storyId: id, number: n }),
      ),
    readLibrary: (actor, at) =>
      config.db.transaction((tx) => readLibrary(tx, who(actor), at)),
    readLibraryDocument: (actor, at) =>
      config.db.transaction((tx) => readLibraryDocument(tx, who(actor), at)),
    readLibraryHistory: (actor, at) =>
      config.db.transaction((tx) => readLibraryHistory(tx, who(actor), at)),
  };
}
