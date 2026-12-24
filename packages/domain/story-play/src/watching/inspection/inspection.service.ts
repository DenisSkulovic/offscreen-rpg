import type { Tx } from '@offscreen/db';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type { LibraryService } from '../../library/library.service.js';
import type { SpendingService } from '../../spending/spending.service.js';
import type { StoryAccessService } from '../../story/story-access.service.js';
import type { StoryListener } from '../../story/story-host.types.js';
import type { Actor, Refusal, Result } from '../../story/story-play.types.js';
import { readsById } from '../../story/stored-text.rules.js';
import { ChangeSubscription } from './change-subscription.state.js';
import { listTextIds, toInspectionSteps } from './inspection-step.mapper.js';
import type { InspectionRepository } from './inspection.repository.js';
import type {
  PreviewSource,
  InspectionEvent,
  InspectionStep,
  PreviewBatch,
  PublishedChanges,
} from './inspection.types.js';
import { PREVIEW_PATTERN, readPreviewMessage } from './preview.rules.js';
import { PreviewSubscription } from './preview-subscription.state.js';

/** One request for a passage's changed documents. */
interface ChangesPage {
  readonly storyId: string;
  readonly passage: number;
  readonly cursor?: string | undefined;
}

const DENIED: Refusal = { refused: 'not_found' };

/**
 * Development inspection (SP-140 to SP-143). It only reads, and only in development. Every read
 * and every stream batch checks the allowlist, the story's opt-in and current read access, and
 * is audited before anything is returned; any denial or audit failure is the same `not_found`.
 */
export class InspectionService implements StoryListener {
  private readonly changeSubscriptions = new Set<ChangeSubscription>();
  private readonly previewSubscriptions = new Map<
    string,
    Set<PreviewSubscription>
  >();

  constructor(
    private readonly access: Pick<
      StoryAccessService,
      'inTransaction' | 'mayRead' | 'readLibraryId' | 'findSetting' | 'readMode'
    >,
    private readonly records: Pick<
      InspectionRepository,
      keyof InspectionRepository
    >,
    private readonly texts: Pick<
      TextStoreService,
      'readTexts' | 'isScopeErased'
    >,
    private readonly spending: Pick<SpendingService, 'readOperation'>,
    private readonly library: Pick<LibraryService, 'readChanges'>,
    /** The developers (user ids) who may inspect. */
    private readonly allowlist: readonly string[],
  ) {}

  async listSteps(
    developer: Actor,
    storyId: string,
  ): Promise<Result<readonly InspectionStep[]>> {
    if (!(await this.disclose(developer, storyId, 'steps'))) {
      return DENIED;
    }
    const records = await this.records.loadSteps(storyId);
    const expenses = await this.readExpenses(records.attempts);
    const mode = await this.access.inTransaction((tx) =>
      this.access.readMode(tx, storyId),
    );
    const recorded = { ...records, expenses, mode };
    const texts = readsById(
      await this.access.inTransaction((tx) =>
        this.texts.readTexts(tx, storyId, listTextIds(recorded)),
      ),
    );
    return toInspectionSteps(recorded, texts);
  }

  /** The documents one passage's publication changed, a page at a time (SP-147). */
  async listChanges(
    developer: Actor,
    storyId: string,
    passage: number,
    cursor?: string,
  ): Promise<Result<PublishedChanges>> {
    const subject = `changes:${String(passage)}`;
    if (!(await this.disclose(developer, storyId, subject))) {
      return DENIED;
    }
    try {
      const changes = await this.access.inTransaction(
        async (tx) =>
          await this.readPublished(tx, { storyId, passage, cursor }),
      );
      return changes ?? DENIED;
    } catch {
      return DENIED;
    }
  }

  /** A stream of `ready`, then `changed` after every commit of the story (SP-148). */
  async events(
    developer: Actor,
    storyId: string,
    signal: AbortSignal,
  ): Promise<Result<AsyncIterable<InspectionEvent>>> {
    if (!(await this.disclose(developer, storyId, 'events'))) {
      return DENIED;
    }
    return this.followStory(developer, storyId, signal);
  }

  /**
   * The output of one attempt from now on, one batch at a time. Permission is asked again before
   * every batch is returned; a refusal, an erased story (SP-204) or a failure ends the stream.
   */
  async preview(
    developer: Actor,
    attemptId: string,
    signal: AbortSignal,
  ): Promise<Result<AsyncIterable<PreviewBatch>>> {
    const storyId = await this.findStory(attemptId);
    if (storyId === undefined) {
      return DENIED;
    }
    const permit = () =>
      this.disclose(
        developer,
        storyId,
        `preview:${attemptId}`,
        async (tx) => !(await this.texts.isScopeErased(tx, storyId)),
      );
    if (!(await permit())) {
      return DENIED;
    }
    return this.followPreview(attemptId, signal, permit);
  }

  /**
   * Takes every batch received on any attempt's channel, with the numbers it was sent with, so a
   * piece lost on the way shows as a gap (SP-149). Resolves once subscribed; returns the release.
   */
  async receivePreviews(source: PreviewSource): Promise<() => Promise<void>> {
    return await source.subscribePattern(
      PREVIEW_PATTERN,
      (message, channel) => {
        const read = readPreviewMessage(message, channel);
        if (read !== undefined) {
          this.receivePreview(read.attemptId, read.batch);
        }
      },
    );
  }

  announce(storyId: string): void {
    for (const open of this.changeSubscriptions) {
      if (open.storyId === storyId) {
        open.hint();
      }
    }
  }

  /** Notices may have been missed: every open stream is told. */
  announceAll(): void {
    for (const open of this.changeSubscriptions) {
      open.hint();
    }
  }

  /** Decides whether the developer may see the story now and audits the decision; a failure refuses. */
  private async disclose(
    developer: Actor,
    storyId: string,
    subject: string,
    alsoRequires: (tx: Tx) => Promise<boolean> = () => Promise.resolve(true),
  ): Promise<boolean> {
    try {
      const granted =
        this.allowlist.includes(developer.userId) &&
        (await this.access.inTransaction(
          async (tx) =>
            (await this.access.findSetting(tx, storyId))?.inspect === true &&
            (await this.access.mayRead(tx, developer, storyId)) &&
            (await alsoRequires(tx)),
        ));
      await this.records.saveAudit({
        developerId: developer.userId,
        storyId,
        subject,
        granted,
      });
      return granted;
    } catch {
      return false;
    }
  }

  /** SP-140: each attempt's expense is its operation's settled total, read through Usage. */
  private async readExpenses(
    attempts: readonly { readonly id: string; readonly operationId: string }[],
  ) {
    const expenses = await Promise.all(
      attempts.map(async ({ id, operationId }) => {
        const operation = await this.spending.readOperation(id, operationId);
        return [id, operation.settledMicrousd] as const;
      }),
    );
    return new Map(expenses);
  }

  private receivePreview(attemptId: string, batch: PreviewBatch): void {
    for (const open of this.previewSubscriptions.get(attemptId) ?? []) {
      open.push(batch);
    }
  }

  private async readPublished(
    tx: Tx,
    { storyId, passage, cursor }: ChangesPage,
  ): Promise<PublishedChanges | undefined> {
    const found = await this.records.findPassageEdition(tx, storyId, passage);
    const libraryId = await this.access.readLibraryId(tx, storyId);
    if (found === undefined || libraryId === undefined) {
      return undefined;
    }
    const ref = { collectionId: libraryId, edition: found.edition ?? 0 };
    return await this.library.readChanges(tx, ref, cursor);
  }

  private async findStory(attemptId: string): Promise<string | undefined> {
    try {
      return await this.records.findAttemptStory(attemptId);
    } catch {
      return undefined;
    }
  }

  /** `ready`, then `changed` after each hint; every hint is permitted again first (SP-148). */
  private async *followStory(
    developer: Actor,
    storyId: string,
    signal: AbortSignal,
  ): AsyncGenerator<InspectionEvent> {
    const open = new ChangeSubscription(storyId);
    this.changeSubscriptions.add(open);
    const leave = (): void => {
      this.changeSubscriptions.delete(open);
      open.end();
    };
    signal.addEventListener('abort', leave, { once: true });
    try {
      // Registered before `ready`, so a commit right after it is not missed.
      yield { type: 'ready', storyId, developerId: developer.userId };
      while (await open.take(signal)) {
        if (!(await this.disclose(developer, storyId, 'events'))) {
          return;
        }
        yield { type: 'changed' };
      }
    } finally {
      signal.removeEventListener('abort', leave);
      leave();
    }
  }

  /** Listens from the call on, not from the first read, so that no piece is missed between them. */
  private followPreview(
    attemptId: string,
    signal: AbortSignal,
    permit: () => Promise<boolean>,
  ): AsyncIterable<PreviewBatch> {
    const open = new PreviewSubscription();
    const all =
      this.previewSubscriptions.get(attemptId) ??
      new Set<PreviewSubscription>();
    this.previewSubscriptions.set(attemptId, all.add(open));
    const leave = (): void => {
      const subscribers = this.previewSubscriptions.get(attemptId);
      subscribers?.delete(open);
      if (subscribers?.size === 0) {
        this.previewSubscriptions.delete(attemptId);
      }
      open.end();
    };
    signal.addEventListener('abort', leave, { once: true });

    async function* batches(): AsyncGenerator<PreviewBatch> {
      try {
        let batch = await open.take(signal);
        while (batch !== undefined) {
          if (!(await permit().catch(() => false))) {
            return;
          }
          yield batch;
          batch = await open.take(signal);
        }
      } finally {
        signal.removeEventListener('abort', leave);
        leave();
      }
    }
    return batches();
  }
}
