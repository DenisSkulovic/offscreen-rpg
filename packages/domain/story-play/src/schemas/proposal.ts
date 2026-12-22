import { DOCUMENT_LIMITS } from '@offscreen/document-collections/schemas';
import { CONTEXT_CAPS } from '@offscreen/agents/turn';
import { z } from 'zod';
import { optionSchema, type Activity, type Option } from './shapes.js';

/** SP-194, SP-195: what one passage and one step may make the system store. */
export const PASSAGE_UNITS = 100_000;
/** SP-96: the spoiler-sensitive documents a Library may ever have held (DC-100's mask bound). */
export const SPOILER_DOCUMENT_LIMIT = 5000;
const MAX_AT_HAND = 20;
const MAX_PATH = 512;
/** SP-192. */
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 5;
const MAX_TITLE = 200;

const pathSchema = z.string().min(1).max(MAX_PATH);
/** A Library path's rule is Document Collections' own, checked before the seal (SP-62). */
const libraryPathSchema = z.string().min(1);

const LIBRARY_PATH_FORM = `relative and slash-separated, with no leading or trailing slash, no empty, "." or ".." part, no backslash, colon or control character, at most ${String(DOCUMENT_LIMITS.pathUnits)} characters (${String(DOCUMENT_LIMITS.pathBytes)} bytes) and ${String(DOCUMENT_LIMITS.pathSegments)} parts, the last at most ${String(DOCUMENT_LIMITS.titleCharacters)} characters`;

/** SP-231: said of both parts that count toward it. */
const NEXT_INPUT = `The premise, this passage and the documents at hand together must fit ${String(CONTEXT_CAPS.inputBytes)} bytes, or the submission is refused.`;

/** SP-229: what `submit` tells the model about each part of a proposal. */
const ABOUT = {
  passage: `The passage, in Markdown: exactly what the participant reads, without a label or a heading that announces it, at most ${String(PASSAGE_UNITS)} characters: either its text, or the workspace file that holds it. ${NEXT_INPUT}`,
  passageFile: `The path of a workspace file you wrote that holds the passage, at most ${String(MAX_PATH)} characters.`,
  passageText: 'The passage itself, in Markdown.',
  title: `Optional title of the passage, at most ${String(MAX_TITLE)} characters.`,
  options: `The intentions offered to the participant after the passage: between ${String(MIN_OPTIONS)} and ${String(MAX_OPTIONS)} of them.`,
  publish:
    "Workspace files to put into the story's Library with this passage, as new or revised documents. Only what is listed here is kept for later passages. Documents already in the Library stay as they are: publish only new or changed ones. The passage is kept by itself and is not published. Empty to publish none.",
  publishFile: `The path of the workspace file you wrote, at most ${String(MAX_PATH)} characters.`,
  publishPath: `The Library path to publish the file to, ${LIBRARY_PATH_FORM}, for example "characters/keeper.md"; its last part becomes the document's title. No document may also be the folder of another. A new path creates a document; the path of an existing one revises it with the file's full text.`,
  spoiler:
    'For a new document only: false marks it ordinary, which the participant may see; true or omitted marks it spoiler-sensitive, which stays hidden from them. A revised document keeps its classification.',
  remove:
    "Library paths of existing documents to remove from the story's Library, each once and none of them also published. Empty to remove none.",
  atHand: `Library paths of the documents whose full text you are given with the next passage, at most ${String(MAX_AT_HAND)}. It replaces the whole list each time, so name again every document that should stay. Each must be in the Library once this submission is published. ${NEXT_INPUT}`,
} as const;

/**
 * The proposal's shape. `bounded` adds the counts and sizes a passage may have (SP-192, SP-194);
 * the Storyteller's `submit` is offered without them, so a proposal beyond a bound reaches the
 * check and is refused as a correctable proposal (SP-62), not rejected by the model's tool call.
 */
function proposalShape(bounded: boolean) {
  const text = z.string().min(1);
  const title = z.string().min(1);
  const options = z.array(optionSchema);
  const atHand = z.array(libraryPathSchema);
  return z.strictObject({
    passage: z
      .union([
        z.strictObject({ file: pathSchema.describe(ABOUT.passageFile) }),
        z.strictObject({
          text: (bounded
            ? text.refine((value) => value.length <= PASSAGE_UNITS, {
                error: 'a passage is at most 100,000 UTF-16 code units',
              })
            : text
          ).describe(ABOUT.passageText),
        }),
      ])
      .describe(ABOUT.passage),
    title: (bounded ? title.max(MAX_TITLE) : title)
      .describe(ABOUT.title)
      .optional(),
    options: (bounded
      ? options.min(MIN_OPTIONS).max(MAX_OPTIONS)
      : options
    ).describe(ABOUT.options),
    publish: z
      .array(
        z.strictObject({
          file: pathSchema.describe(ABOUT.publishFile),
          path: libraryPathSchema.describe(ABOUT.publishPath),
          spoiler: z.boolean().describe(ABOUT.spoiler).optional(),
        }),
      )
      .describe(ABOUT.publish),
    remove: z.array(libraryPathSchema).describe(ABOUT.remove),
    atHand: (bounded ? atHand.max(MAX_AT_HAND) : atHand).describe(ABOUT.atHand),
  });
}

export const proposalSchema = proposalShape(true);

/** What `submit` accepts from the model; `checkProposal` applies the bounds. */
export const submitInputSchema = proposalShape(false);

export interface Proposal {
  readonly passage: { readonly file: string } | { readonly text: string };
  readonly title?: string | undefined;
  readonly options: readonly Option[];
  /** A new document is spoiler-sensitive unless classified ordinary (SP-63). */
  readonly publish: readonly {
    readonly file: string;
    readonly path: string;
    readonly spoiler: boolean;
  }[];
  readonly remove: readonly string[];
  readonly atHand: readonly string[];
}

/** SP-61, SP-62: a proposal that cannot publish is a correctable refusal naming its problems. */
export function checkProposal(input: unknown):
  | { readonly ok: true; readonly proposal: Proposal }
  | {
      readonly ok: false;
      readonly problems: readonly string[];
      /** Present when only bounds failed, so the other checks can still be made. */
      readonly draft?: Proposal;
    } {
  const parsed = proposalSchema.safeParse(input);
  if (!parsed.success) {
    const shaped = submitInputSchema.safeParse(input);
    return {
      ok: false,
      problems: parsed.error.issues.map(
        (issue) => `${issue.path.join('.') || 'proposal'}: ${issue.message}`,
      ),
      ...(shaped.success ? { draft: asProposal(shaped.data) } : {}),
    };
  }
  return { ok: true, proposal: asProposal(parsed.data) };
}

function asProposal({
  publish,
  ...rest
}: z.infer<typeof submitInputSchema>): Proposal {
  return {
    ...rest,
    publish: publish.map((p) => ({ ...p, spoiler: p.spoiler !== false })),
  };
}

const WORKSPACE_CHANGES = new Set([
  'write_file',
  'edit_file',
  'move_file',
  'delete',
]);

/** SP-92: the activity the committed tool calls show; nothing is reported that did not happen. */
export function activityOf(calls: readonly string[]): Activity {
  const last = calls.at(-1);
  if (last === undefined) {
    return 'orienting';
  }
  if (last === 'submit') {
    return 'submitting';
  }
  if (WORKSPACE_CHANGES.has(last)) {
    const earlier = calls.slice(0, -1).some((c) => WORKSPACE_CHANGES.has(c));
    return earlier ? 'revising' : 'drafting';
  }
  return last === 'library_search' || last === 'library_list'
    ? 'researching'
    : 'reading';
}
