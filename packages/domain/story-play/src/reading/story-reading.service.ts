import type { Tx } from '@offscreen/db';
import type { ProfilePinService } from '@offscreen/storyteller';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type {
  Illustration,
  Passage,
  PassageSummary,
  StartOffer,
  StartState,
  StorySummary,
  StoryPrompts,
  StoryView,
} from '../schemas/responses.schema.js';
import type { StepState } from '../schemas/shapes.schema.js';
import type { StepAdmissionService } from '../steps/admission/step-admission.service.js';
import type { StoryAccessService } from '../story/story-access.service.js';
import {
  NOT_FOUND,
  type Actor,
  type Page,
  type Mode,
  type Result,
  type StepKind,
} from '../story/story-play.types.js';
import { readsById } from '../story/stored-text.rules.js';
import { pinnedCaptureSchema, stepKindSchema } from '../story/stored.schema.js';
import { finishOf } from '../story/step-finish.rules.js';
import { isDecisionOpen } from '../setup/setup.rules.js';
import type { StoryReadingRepository } from './story-reading.repository.js';
import {
  isWriting,
  toSetupCommands,
  toSetupState,
  toPassage,
  toPassageSummary,
  toStepState,
  type AttemptRow,
  type BeginningRow,
  type PassageRow,
} from './story-view.mapper.js';

const PAGE = 20;

/** What a passage's illustration offers or shows to an actor (SP-213). */
export interface IllustrationOffer {
  offerFor(
    tx: Tx,
    actor: Actor,
    at: { readonly storyId: string; readonly number: number },
  ): Promise<Illustration | undefined>;
}

/** A participant's reads of a story, each authorized first. */
export class StoryReadingService {
  constructor(
    private readonly access: Pick<
      StoryAccessService,
      | 'inTransaction'
      | 'mayRead'
      | 'mayPlay'
      | 'mayAdminister'
      | 'readTitle'
      | 'readSetupPrompts'
      | 'listForMember'
      | 'readCreation'
      | 'readMode'
    >,
    private readonly records: Pick<
      StoryReadingRepository,
      keyof StoryReadingRepository
    >,
    private readonly texts: Pick<TextStoreService, 'readTexts'>,
    private readonly illustration: IllustrationOffer,
    private readonly steps: Pick<
      StepAdmissionService,
      | 'findCurrentSetup'
      | 'findSetupRetryRefusal'
      | 'readMaximum'
      | 'readStartOffer'
    >,
    private readonly profiles: Pick<ProfilePinService, 'readNames'>,
  ) {}

  async readStory(actor: Actor, storyId: string): Promise<Result<StoryView>> {
    return await this.access.inTransaction(async (tx) => {
      if (!(await this.access.mayRead(tx, actor, storyId))) {
        return NOT_FOUND;
      }
      const title = await this.access.readTitle(tx, storyId);
      if (title === undefined) {
        return NOT_FOUND;
      }
      const mode = await this.access.readMode(tx, storyId);
      const latest = await this.records.findLatestPassage(tx, storyId);
      const { continuation, setup } = await this.readProgress(tx, actor, {
        storyId,
        mode,
      });
      const maximum = this.steps.readMaximum('continuation', mode);
      const offersNext =
        latest !== undefined &&
        continuation === null &&
        (await this.access.mayPlay(tx, actor, storyId));
      const mayRename = await this.access.mayAdminister(tx, actor, storyId);
      return {
        storyId,
        title,
        ...(mayRename && { mayRename }),
        mode,
        passage:
          latest === undefined
            ? null
            : await this.readShownPassage(tx, actor, latest),
        continuation,
        next: offersNext ? { maximum } : null,
        ...(setup && { setup }),
      };
    });
  }

  /** SP-383: until the story begins, and only for who may play. */
  async readPrompts(
    actor: Actor,
    storyId: string,
  ): Promise<Result<StoryPrompts>> {
    return await this.access.inTransaction(async (tx) => {
      if (!(await this.access.mayPlay(tx, actor, storyId))) {
        return NOT_FOUND;
      }
      const latest = await this.records.findLatestStep(tx, storyId);
      if (latest?.step.kind !== 'setup') {
        return NOT_FOUND;
      }
      const prompts = await this.access.readSetupPrompts(
        tx,
        storyId,
        await this.steps.findCurrentSetup(tx, storyId),
      );
      const { current, written, kept } = prompts;
      return isDecisionOpen(prompts)
        ? { current, earlier: kept ?? written }
        : { current };
    });
  }

  /** SP-97: the actor's stories, with the state of what each began with. Paging and its cursor are Stories'. */
  async listStories(
    actor: Actor,
    cursor?: string,
  ): Promise<Result<Page<StorySummary>>> {
    return await this.access.inTransaction(async (tx) => {
      const page = await this.access.listForMember(tx, actor, { cursor });
      if (page.kind === 'invalid-cursor') {
        return { refused: 'invalid_request' as const };
      }
      const items = await this.summarize(tx, page.items);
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
        return NOT_FOUND;
      }
      const cursor = before === undefined ? undefined : Number(before);
      if (cursor !== undefined && !Number.isInteger(cursor)) {
        return { refused: 'invalid_request' as const };
      }
      return await this.readPassagePage(tx, storyId, cursor);
    });
  }

  async readPassage(
    actor: Actor,
    storyId: string,
    number: number,
  ): Promise<Result<Passage>> {
    return await this.access.inTransaction(async (tx) => {
      if (!(await this.access.mayRead(tx, actor, storyId))) {
        return NOT_FOUND;
      }
      const row = await this.records.findPassage(tx, storyId, number);
      return row === undefined
        ? NOT_FOUND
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

  /** The step being written or failed and, until the story begins, how its setup stands. */
  private async readProgress(
    tx: Tx,
    actor: Actor,
    { storyId, mode }: { readonly storyId: string; readonly mode: Mode },
  ): Promise<Pick<StoryView, 'continuation' | 'setup'>> {
    const latest = await this.records.findLatestStep(tx, storyId);
    if (latest === undefined) {
      return { continuation: null };
    }
    const { step } = latest;
    const kind = stepKindSchema.parse(step.kind);
    const attempt = finishOf(step, latest.setup)
      ? undefined
      : await this.records.findLatestAttempt(tx, step.id);
    const shown =
      attempt &&
      (await this.readStepState(tx, { ...step, kind, mode }, attempt));
    return kind === 'setup'
      ? await this.readSetup(tx, actor, {
          storyId,
          mode,
          stepId: step.id,
          shown,
        })
      : { continuation: shown ?? null };
  }

  /** SP-373: somebody who may not play is offered neither a command nor the retry. */
  private async readSetup(
    tx: Tx,
    actor: Actor,
    {
      storyId,
      mode,
      stepId,
      shown,
    }: {
      readonly storyId: string;
      readonly mode: Mode;
      readonly stepId: string;
      readonly shown: StepState | undefined;
    },
  ): Promise<Pick<StoryView, 'continuation' | 'setup'>> {
    const mayPlay = await this.access.mayPlay(tx, actor, storyId);
    const setup = await this.steps.findCurrentSetup(tx, storyId);
    const prompts = await this.access.readSetupPrompts(tx, storyId, setup);
    const current = setup?.number ?? null;
    const decisionOpen = isDecisionOpen(prompts);
    const commands =
      mayPlay && shown?.state !== 'writing'
        ? toSetupCommands({
            stepId,
            revision: prompts.current.revision,
            current,
            decisionOpen,
            maxima: {
              setup: this.steps.readMaximum('setup', mode),
              opening: this.steps.readMaximum('opening', mode),
            },
          })
        : {};
    return {
      continuation:
        shown?.state === 'failed' && !mayPlay
          ? { state: shown.state, reason: shown.reason }
          : (shown ?? null),
      setup: { current, decisionOpen, commands },
    };
  }

  /** A failed setup that SP-370 would refuse to try again is shown without its retry. */
  private async readStepState(
    tx: Tx,
    step: {
      readonly storyId: string;
      readonly kind: StepKind;
      readonly mode: Mode;
      readonly setupNumber: number | null;
      readonly configurationRevision: number;
    },
    attempt: Pick<AttemptRow, 'id' | 'state' | 'failureReason'>,
  ): Promise<StepState | undefined> {
    const maximum = this.steps.readMaximum(step.kind, step.mode);
    if (isWriting(attempt)) {
      const calls = await this.records.listRecordedCalls(tx, attempt.id);
      return toStepState(attempt, maximum, calls);
    }
    const isRefused =
      step.kind === 'setup' &&
      (await this.steps.findSetupRetryRefusal(tx, step)) !== undefined;
    return toStepState(attempt, isRefused ? undefined : maximum, []);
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

  /** One read of the beginnings and one of the profile names, however many stories there are (SP-233). */
  private async summarize(
    tx: Tx,
    stories: readonly {
      readonly storyId: string;
      readonly title: string;
      readonly canAdmin: boolean;
    }[],
  ): Promise<StorySummary[]> {
    const beginnings = await this.records.listBeginnings(
      tx,
      stories.map(({ storyId }) => storyId),
    );
    const byStory = new Map(
      beginnings.map((beginning) => [
        beginning.storyId,
        {
          revisionId: pinnedCaptureSchema.parse(beginning.capture).profile
            .revisionId,
          state:
            beginning.kind === 'setup'
              ? { state: toSetupState(beginning) }
              : this.toOpeningState(beginning),
        },
      ]),
    );
    const names = await this.profiles.readNames(
      tx,
      [...byStory.values()].map(({ revisionId }) => revisionId),
    );
    return stories.map(({ storyId, title, canAdmin }) => {
      const beginning = byStory.get(storyId);
      const profileName = beginning && names.get(beginning.revisionId);
      if (beginning === undefined || profileName === undefined) {
        throw new Error('story has no first step or no setting');
      }
      return {
        storyId,
        title,
        ...(canAdmin && { mayRename: true as const }),
        ...beginning.state,
        profileName,
      };
    });
  }

  /** The opening step's state (SP-97). */
  private toOpeningState({
    publishedPassage,
    mode,
    attempt,
  }: BeginningRow): Pick<StorySummary, 'state' | 'retry'> {
    if (publishedPassage !== null) {
      return { state: 'playable' };
    }
    const maximum = this.steps.readMaximum('opening', mode);
    const shown = attempt && toStepState(attempt, maximum, []);
    return shown?.state === 'failed'
      ? { state: 'opening_failed', retry: shown.retry }
      : { state: 'being_started' };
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
    const [beginning] = await this.records.listBeginnings(tx, [storyId]);
    const shown =
      beginning?.attempt &&
      (await this.readStepState(tx, beginning, beginning.attempt));
    if (beginning?.kind === 'setup') {
      return {
        state: toSetupState(beginning),
        storyId,
        ...(shown && { step: shown }),
      };
    }
    return shown
      ? {
          state: shown.state === 'writing' ? 'being_started' : shown.state,
          storyId,
          step: shown,
        }
      : { state: 'playable', storyId };
  }
}
