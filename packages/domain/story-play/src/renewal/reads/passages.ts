import { and, desc, eq, lt } from 'drizzle-orm';
import { story } from '@offscreen/stories/db';
import { readTexts } from '../content/read.js';
import {
  storyChoice,
  storyPassage,
  storyStep,
} from '../db/tables/progression.js';
import { mayRead } from '../commands/story.js';
import type { Actor, Refusal, Tx } from '../commands/shared.js';
import { refuse } from '../commands/shared.js';
import type { Option } from '../schemas/shapes.js';
import { captureSchema, optionsSchema, settingsSchema } from './stored.js';

export type ContentState = 'present' | 'erased' | 'corrupt';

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
}

export interface PassageSummary {
  readonly number: number;
  readonly title?: string;
  readonly preview: string;
  readonly publishedAt: string;
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly next?: string;
}

const PAGE = 20;
const PREVIEW_UNITS = 160;

export const notFound = (): Refusal => refuse('not_found');

/** Authorizes a read, or answers not found (SP-99). */
export async function readable(
  tx: Tx,
  actor: Actor,
  storyId: string,
): Promise<boolean> {
  return (
    (await mayRead(tx, actor, storyId)) && (await storyExists(tx, storyId))
  );
}

async function storyExists(tx: Tx, storyId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: story.id })
    .from(story)
    .where(eq(story.id, storyId));
  return row !== undefined;
}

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
export async function passageOf(tx: Tx, row: PassageRow): Promise<Passage> {
  const text = (await readTexts(tx, row.storyId, [row.textId])).get(row.textId);
  const chosen = await chosenOption(tx, row);
  return {
    number: row.number,
    ...(row.title === '' ? {} : { title: row.title }),
    text: text?.state === 'present' ? text.text : '',
    content: text?.state ?? 'corrupt',
    options: optionsSchema.parse(row.options),
    ...(chosen === undefined ? {} : { chosen }),
    provenance: row.provenance === 'authored' ? 'authored' : 'storyteller',
    profile: await profileOf(tx, row),
    settings: settingsSchema.parse(row.settings),
    edition: row.libraryEdition ?? 0,
    publishedAt: new Date(row.publishedAt).toISOString(),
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
  actor: Actor,
  storyId: string,
  number: number,
): Promise<Passage | Refusal> {
  if (!(await readable(tx, actor, storyId))) {
    return notFound();
  }
  const row = await findPassage(tx, storyId, number);
  return row === undefined ? notFound() : await passageOf(tx, row);
}

export async function listPassages(
  tx: Tx,
  actor: Actor,
  storyId: string,
  before?: string,
): Promise<Page<PassageSummary> | Refusal> {
  if (!(await readable(tx, actor, storyId))) {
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
  const items = page.map((r) => {
    const t = texts.get(r.textId);
    const preview =
      t?.state === 'present'
        ? t.text.slice(0, PREVIEW_UNITS) || '(empty)'
        : '(unavailable)';
    return {
      number: r.number,
      ...(r.title === '' ? {} : { title: r.title }),
      preview,
      publishedAt: new Date(r.publishedAt).toISOString(),
    };
  });
  const last = page.at(-1);
  return rows.length > PAGE && last !== undefined
    ? { items, next: String(last.number) }
    : { items };
}
