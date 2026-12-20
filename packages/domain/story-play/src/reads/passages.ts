import { and, desc, eq, lt } from 'drizzle-orm';
import {
  contentState,
  readTexts,
  type ContentState,
  type StoredText,
} from '../text.js';
import {
  storyChoice,
  storyPassage,
  storyStep,
} from '../db/tables/progression.js';
import { mayRead } from '../commands/story.js';
import type {
  Actor,
  Refusal,
  StoryPlayConfig,
  Tx,
} from '../commands/shared.js';
import { refuse } from '../commands/shared.js';
import type { Illustration } from '../schemas/responses.js';
import type { Option } from '../schemas/shapes.js';
import { illustrationOf } from '../illustrations/read.js';
import { captureSchema, optionsSchema, settingsSchema } from './stored.js';

export type { ContentState };

export interface Passage {
  readonly number: number;
  readonly title?: string;
  readonly text: string;
  readonly content: ContentState;
  readonly options: readonly Option[];
  readonly chosen?: number;
  readonly provenance: 'authored' | 'storyteller';
  readonly profile: { readonly id: string; readonly revision: number } | null;
  readonly settings: Readonly<Record<string, unknown>>;
  readonly edition: number;
  readonly publishedAt: string;
  readonly illustration?: Illustration;
}

export interface PassageSummary {
  readonly number: number;
  readonly title?: string;
  readonly preview: string;
  readonly options: readonly Option[];
  readonly publishedAt: string;
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly next?: string;
}

const PAGE = 20;
const PREVIEW_UNITS = 160;

export const notFound = (): Refusal => refuse('not_found');

type PassageRow = typeof storyPassage.$inferSelect;

async function chosenOption(tx: Tx, row: PassageRow) {
  const [choice] = await tx
    .select({ option: storyChoice.option })
    .from(storyChoice)
    .where(
      and(
        eq(storyChoice.storyId, row.storyId),
        eq(storyChoice.passage, row.number),
      ),
    );
  return choice?.option;
}

/** An authored passage has no profile (SP-84); a generated one names its step's captured profile. */
async function profileOf(tx: Tx, row: PassageRow) {
  if (row.stepId === null || row.profileRevision === null) {
    return null;
  }
  const [step] = await tx
    .select({ capture: storyStep.capture })
    .from(storyStep)
    .where(eq(storyStep.id, row.stepId));
  // An unparsable capture is an integrity failure, not a reason to guess.
  const capture = captureSchema.parse(step?.capture);
  return { id: capture.profile.profileId, revision: row.profileRevision };
}

/** One stored passage as published, with the option chosen from it (SP-95). */
export async function passageOf(
  tx: Tx,
  config: StoryPlayConfig,
  actor: Actor,
  row: PassageRow,
): Promise<Passage> {
  const illustration = await illustrationOf(tx, config, actor, row);
  const text = (await readTexts(tx, row.storyId, [row.textId])).get(row.textId);
  const chosen = await chosenOption(tx, row);
  return {
    number: row.number,
    ...(row.title === '' ? {} : { title: row.title }),
    text: text?.state === 'present' ? text.text : '',
    content: contentState(text),
    options: optionsSchema.parse(row.options),
    ...(chosen === undefined ? {} : { chosen }),
    provenance: row.provenance === 'authored' ? 'authored' : 'storyteller',
    profile: await profileOf(tx, row),
    settings: settingsSchema.parse(row.settings),
    edition: row.libraryEdition ?? 0,
    publishedAt: new Date(row.publishedAt).toISOString(),
    ...(illustration && { illustration }),
  };
}

export async function findPassage(tx: Tx, storyId: string, number: number) {
  const [row] = await tx
    .select()
    .from(storyPassage)
    .where(
      and(eq(storyPassage.storyId, storyId), eq(storyPassage.number, number)),
    );
  return row;
}

export async function readPassage(
  tx: Tx,
  config: StoryPlayConfig,
  actor: Actor,
  at: { readonly storyId: string; readonly number: number },
): Promise<Passage | Refusal> {
  const { storyId, number } = at;
  if (!(await mayRead(tx, actor, storyId))) {
    return notFound();
  }
  const row = await findPassage(tx, storyId, number);
  return row === undefined
    ? notFound()
    : await passageOf(tx, config, actor, row);
}

function summaryOf(
  row: PassageRow,
  text: StoredText | undefined,
): PassageSummary {
  const preview =
    text?.state === 'present'
      ? text.text.slice(0, PREVIEW_UNITS) || '(empty)'
      : '(unavailable)';
  return {
    number: row.number,
    ...(row.title === '' ? {} : { title: row.title }),
    preview,
    options: optionsSchema.parse(row.options),
    publishedAt: new Date(row.publishedAt).toISOString(),
  };
}

export async function listPassages(
  tx: Tx,
  actor: Actor,
  storyId: string,
  before?: string,
): Promise<Page<PassageSummary> | Refusal> {
  if (!(await mayRead(tx, actor, storyId))) {
    return notFound();
  }
  const limit = before === undefined ? undefined : Number(before);
  if (limit !== undefined && !Number.isInteger(limit)) {
    return refuse('invalid_input');
  }
  const rows = await tx
    .select()
    .from(storyPassage)
    .where(
      and(
        eq(storyPassage.storyId, storyId),
        limit === undefined ? undefined : lt(storyPassage.number, limit),
      ),
    )
    .orderBy(desc(storyPassage.number))
    .limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  const texts = await readTexts(
    tx,
    storyId,
    page.map((r) => r.textId),
  );
  const items = page.map((r) => summaryOf(r, texts.get(r.textId)));
  const last = page.at(-1);
  return rows.length > PAGE && last !== undefined
    ? { items, next: String(last.number) }
    : { items };
}
