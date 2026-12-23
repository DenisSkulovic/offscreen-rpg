import type { ChosenOption } from './choosing-an-option/choose-option.service.js';
import { readStart, type StartState } from './commands/read-start.js';
import {
  requestIllustration,
  type IllustrationRequested,
} from './illustrations/request.js';
import type { NextAttempt } from './retrying-a-step/next-attempt.service.js';
import type { Actor, Result } from './story-play.types.js';
import type { StoryPlayConfig } from './story-play-config.types.js';
import {
  readIllustration,
  type IllustrationImage,
} from './illustrations/read.js';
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
import type { StartedStory } from './starting-a-story/start-story.service.js';
import { createStoredImageServices } from '@offscreen/model-execution';
import { createStoryPlayServices } from './story-play.module.js';
import { eraseStory } from './progress/erase-story.js';
import { receiveNotices, type NoticeSource } from './progress/notices.js';
import {
  createSubscriptions,
  type ChangeNotice,
} from './progress/subscribe.js';

export type { StoryPlayConfig } from './story-play-config.types.js';

/** The renewed Story Play: commands, reads, progress and erasure. */
export interface StoryPlay {
  start(actor: Actor, input: unknown): Promise<Result<StartedStory>>;
  readStart(actor: Actor, clientKey: string): Promise<StartState>;
  /** SP-200: the maximum a start would draw, before the first click. */
  readStartOffer(actor: Actor, mode: unknown): Promise<Result<StartOffer>>;
  choose(actor: Actor, input: unknown): Promise<Result<ChosenOption>>;
  retry(actor: Actor, input: unknown): Promise<Result<NextAttempt>>;
  /** SP-208 to SP-212: asks for an illustration of a published passage. */
  requestIllustration(
    actor: Actor,
    input: unknown,
  ): Promise<Result<IllustrationRequested>>;
  /** SP-217: the stored image of a shown illustration; every other case is `not_found`. */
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
const toActor = (actor: Actor): Actor => ({ userId: actor.userId });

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
  const services = createStoryPlayServices(config);
  return {
    receiveNotices: (source) => receiveNotices(source, announce, announceAll),
    subscribe: (actor, storyId, signal) =>
      subscriptions.subscribe(toActor(actor), storyId, signal),
    eraseStory: (storyId) => eraseStory(services.attemptEnds, config, storyId),
    start: (actor, input) => services.startStory.start(toActor(actor), input),
    readStart: (actor, clientKey) =>
      readStart(config, toActor(actor), clientKey),
    readStartOffer: (_actor, mode) =>
      Promise.resolve(readStartOffer(config, mode)),
    choose: (actor, input) =>
      services.chooseOption.choose(toActor(actor), input),
    retry: (actor, input) => services.retryStep.retry(toActor(actor), input),
    ...illustrationCommands(config, services),
    readStory: (actor, id) =>
      config.db.transaction((tx) => readStory(tx, config, toActor(actor), id)),
    listStories: (actor, cursor) =>
      config.db.transaction((tx) =>
        listStories(tx, config, toActor(actor), cursor),
      ),
    listPassages: (actor, id, before) =>
      config.db.transaction((tx) =>
        listPassages(tx, toActor(actor), id, before),
      ),
    readPassage: (actor, id, n) =>
      config.db.transaction((tx) =>
        readPassage(tx, config, toActor(actor), { storyId: id, number: n }),
      ),
    readLibrary: (actor, at) =>
      config.db.transaction((tx) => readLibrary(tx, toActor(actor), at)),
    readLibraryDocument: (actor, at) =>
      config.db.transaction((tx) =>
        readLibraryDocument(tx, toActor(actor), at),
      ),
    readLibraryHistory: (actor, at) =>
      config.db.transaction((tx) => readLibraryHistory(tx, toActor(actor), at)),
  };
}

/** Asking for an illustration and reading its image. */
function illustrationCommands(
  config: StoryPlayConfig,
  { spending, attemptEnds }: ReturnType<typeof createStoryPlayServices>,
): Pick<StoryPlay, 'requestIllustration' | 'readIllustration'> {
  const stored =
    config.illustrations &&
    createStoredImageServices({ db: config.db, ...config.illustrations });
  const { imageJobs } = attemptEnds.modelExecution;
  return {
    requestIllustration: (actor, input) =>
      requestIllustration(spending, imageJobs, config, {
        actor: toActor(actor),
        input,
      }),
    readIllustration: (actor, at) =>
      readIllustration(config, stored?.images, toActor(actor), at),
  };
}
