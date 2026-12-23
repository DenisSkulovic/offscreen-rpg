import type { Tx } from '@offscreen/db';
import type { ProfilePinService } from '@offscreen/storyteller';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type { Illustration } from '../schemas/responses.schema.js';
import type { StepState } from '../schemas/shapes.schema.js';
import type { StepAdmissionService } from '../steps/admission/step-admission.service.js';
import type { StoryAccessService } from '../story/story-access.service.js';
import type {
  Actor,
  Page,
  Mode,
  Refusal,
  Result,
  StepKind,
} from '../story/story-play.types.js';
import { readsById } from '../story/stored-text.rules.js';
import { pinnedCaptureSchema } from '../story/stored.schema.js';
import type { StoryReadingRepository } from './story-reading.repository.js';
import {
  isWriting,
  toPassage,
  toPassageSummary,
  toStepState,
  type AttemptRow,
  type PassageRow,
} from './story-view.mapper.js';
import type {
  Passage,
  PassageSummary,
  StartOffer,
  StartState,
  StorySummary,
  StoryView,
} from './story-view.types.js';

const PAGE = 20;

/** What a passage's illustration offers or shows to an actor (SP-213). */
export interface IllustrationOffer {
  offerFor(
    tx: Tx,
    actor: Actor,
    at: { readonly storyId: string; readonly number: number },
  ): Promise<Illustration | undefined>;
}

type OpeningStep = NonNullable<
  Awaited<ReturnType<StoryReadingRepository['findOpeningStep']>>
>;

const notFound = (): Refusal => ({ refused: 'not_found' });

/** A participant's reads of a story, each authorized first. */
export class StoryReadingService {
  constructor(
    private readonly access: Pick<
      StoryAccessService,
      | 'inTransaction'
      | 'mayRead'
      | 'mayPlay'
      | 'readTitle'
      | 'listForMember'
      | 'readCreation'
    >,
    private readonly records: Pick<
      StoryReadingRepository,
      keyof StoryReadingRepository
    >,
    private readonly texts: Pick<TextStoreService, 'readTexts'>,
    private readonly illustration: IllustrationOffer,
    private readonly steps: Pick<
      StepAdmissionService,
      'readMaximum' | 'readStartOffer'
    >,
    private readonly profiles: Pick<ProfilePinService, 'readRevision'>,
  ) {}

  async readStory(actor: Actor, storyId: string): Promise<Result<StoryView>> {
    return await this.access.inTransaction(async (tx) => {
      if (!(await this.access.mayRead(tx, actor, storyId))) {
        return notFound();
      }
      const title = await this.access.readTitle(tx, storyId);
      if (title === undefined) {
        return notFound();
      }
      const mode = await this.records.readMode(tx, storyId);
      const latest = await this.records.findLatestPassage(tx, storyId);
      const continuation = await this.readContinuation(tx, storyId, mode);
      const maximum = this.steps.readMaximum('continuation', mode);
      const offersNext =
        latest !== undefined &&
        continuation === null &&
        (await this.access.mayPlay(tx, actor, storyId));
      return {
        storyId,
        title,
        mode,
        passage:
          latest === undefined
            ? null
            : await this.readShownPassage(tx, actor, latest),
        continuation,
        next: offersNext ? { maximum } : null,
      };
    });
  }

  /** SP-97: the actor's stories, with the opening's state. Paging and its cursor are Stories'. */
  async listStories(
    actor: Actor,
    cursor?: string,
  ): Promise<Result<Page<StorySummary>>> {
    return await this.access.inTransaction(async (tx) => {
      const page = await this.access.listForMember(tx, actor, { cursor });
      if (page.kind === 'invalid-cursor') {
        return { refused: 'invalid_input' as const };
      }
      const items: StorySummary[] = [];
      for (const row of page.items) {
        items.push(await this.summarize(tx, row));
      }
      return page.nextCursor === undefined
        ? { items }
        : { items, next: page.nextCursor };
    });
  }

  async listPassages(
    actor: Actor,
    storyId: string,
    before?: string,
  ): Promise<Result<Page<PassageSummary>>> {
    return await this.access.inTransaction(async (tx) => {
      if (!(await this.access.mayRead(tx, actor, storyId))) {
        return notFound();
      }
      const limit = before === undefined ? undefined : Number(before);
      if (limit !== undefined && !Number.isInteger(limit)) {
        return { refused: 'invalid_input' as const };
      }
      return await this.readPassagePage(tx, storyId, limit);
    });
  }

  async readPassage(
    actor: Actor,
    storyId: string,
    number: number,
  ): Promise<Result<Passage>> {
    return await this.access.inTransaction(async (tx) => {
      if (!(await this.access.mayRead(tx, actor, storyId))) {
        return notFound();
      }
      const row = await this.records.findPassage(tx, storyId, number);
      return row === undefined
        ? notFound()
        : await this.readShownPassage(tx, actor, row);
    });
  }

  /** SP-18, SP-98: how far the start under this client key has come. */
  async readStart(actor: Actor, clientKey: string): Promise<StartState> {
    return await this.access.inTransaction(
      async (tx) => await this.readStartIn(tx, actor, clientKey),
    );
  }

  /** SP-200: the maximum a start would draw, before the first click. */
  readStartOffer(mode: unknown): Result<StartOffer> {
    return this.steps.readStartOffer(mode);
  }

  private async readContinuation(
    tx: Tx,
    storyId: string,
    mode: Mode,
  ): Promise<StepState | null> {
    const pending = await this.records.findPendingStep(tx, storyId);
    if (pending === undefined) {
      return null;
    }
    const attempt = await this.records.findLatestAttempt(tx, pending.id);
    if (attempt === undefined) {
      return null;
    }
    const kind = pending.kind === 'opening' ? 'opening' : 'continuation';
    return (await this.readStepState(tx, { kind, mode }, attempt)) ?? null;
  }

  private async readStepState(
    tx: Tx,
    step: { readonly kind: StepKind; readonly mode: Mode },
    attempt: AttemptRow,
  ): Promise<StepState | undefined> {
    const calls = isWriting(attempt)
      ? await this.records.listRecordedCalls(tx, attempt.id)
      : [];
    const maximum = this.steps.readMaximum(step.kind, step.mode);
    return toStepState(attempt, maximum, calls);
  }

  private async readShownPassage(
    tx: Tx,
    actor: Actor,
    row: PassageRow,
  ): Promise<Passage> {
    const { storyId, number } = row;
    const illustration = await this.illustration.offerFor(tx, actor, row);
    const texts = readsById(
      await this.texts.readTexts(tx, storyId, [row.textId]),
    );
    const chosen = await this.records.findChosenOption(tx, storyId, number);
    const capture = await this.records.findStepCapture(tx, row.stepId);
    return toPassage({
      row,
      text: texts.get(row.textId),
      chosen,
      capture,
      illustration,
    });
  }

  private async readPassagePage(
    tx: Tx,
    storyId: string,
    before: number | undefined,
  ): Promise<Page<PassageSummary>> {
    const rows = await this.records.listPassages(tx, storyId, before, PAGE + 1);
    const page = rows.slice(0, PAGE);
    const texts = readsById(
      await this.texts.readTexts(
        tx,
        storyId,
        page.map((r) => r.textId),
      ),
    );
    const items = page.map((r) => toPassageSummary(r, texts.get(r.textId)));
    const last = page.at(-1);
    return rows.length > PAGE && last !== undefined
      ? { items, next: String(last.number) }
      : { items };
  }

  private async summarize(
    tx: Tx,
    row: { readonly storyId: string; readonly title: string },
  ): Promise<StorySummary> {
    const step = await this.records.findOpeningStep(tx, row.storyId);
    if (step === undefined) {
      throw new Error('story has no opening step');
    }
    return {
      storyId: row.storyId,
      title: row.title,
      ...(await this.readOpeningState(tx, row.storyId, step)),
      profileName: await this.readProfileName(tx, step),
    };
  }

  /** The opening step's state (SP-97). */
  private async readOpeningState(
    tx: Tx,
    storyId: string,
    step: OpeningStep,
  ): Promise<Pick<StorySummary, 'state' | 'retry'>> {
    if (step.publishedPassage !== null) {
      return { state: 'playable' };
    }
    const shown = await this.readOpeningAttempt(tx, storyId, step.id);
    return shown?.state === 'failed'
      ? { state: 'opening_failed', retry: shown.retry }
      : { state: 'being_started' };
  }

  private async readOpeningAttempt(
    tx: Tx,
    storyId: string,
    stepId: string,
  ): Promise<StepState | undefined> {
    const attempt = await this.records.findLatestAttempt(tx, stepId);
    if (attempt === undefined) {
      return undefined;
    }
    const mode = await this.records.readMode(tx, storyId);
    return await this.readStepState(tx, { kind: 'opening', mode }, attempt);
  }

  /** The name of the profile the opening step captured. */
  private async readProfileName(tx: Tx, step: OpeningStep): Promise<string> {
    const { profileId, revisionId } = pinnedCaptureSchema.parse(
      step.capture,
    ).profile;
    const revision = await this.profiles.readRevision(tx, {
      profileId,
      revisionId,
    });
    return revision.name;
  }

  private async readStartIn(
    tx: Tx,
    actor: Actor,
    clientKey: string,
  ): Promise<StartState> {
    const creation = await this.access.readCreation(tx, actor, clientKey);
    if (
      creation.kind !== 'replayed' ||
      !(await this.access.mayPlay(tx, actor, creation.storyId))
    ) {
      return { state: 'not_found' };
    }
    const { storyId } = creation;
    const step = await this.records.findOpeningStep(tx, storyId);
    if (step === undefined) {
      return { state: 'playable', storyId };
    }
    const shown = await this.readOpeningAttempt(tx, storyId, step.id);
    if (shown === undefined) {
      return { state: 'playable', storyId };
    }
    return {
      state: shown.state === 'writing' ? 'being_started' : shown.state,
      storyId,
      step: shown,
    };
  }
}
