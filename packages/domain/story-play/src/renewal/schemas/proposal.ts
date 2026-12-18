import { z } from 'zod';
import { optionSchema, type Activity, type Option } from './shapes.js';

/** SP-194, SP-195: what one passage and one step may make the system store. */
export const PASSAGE_UNITS = 100_000;
/** SP-96: the spoiler-sensitive documents a Library may ever have held (DC-100's mask bound). */
export const SPOILER_DOCUMENT_LIMIT = 5000;
const MAX_AT_HAND = 20;
const MAX_PATH = 512;

const pathSchema = z.string().min(1).max(MAX_PATH);

const proposalSchema = z.strictObject({
  passage: z.union([
    z.strictObject({ file: pathSchema }),
    z.strictObject({
      text: z
        .string()
        .min(1)
        .refine((text) => text.length <= PASSAGE_UNITS, {
          error: 'a passage is at most 100,000 UTF-16 code units',
        }),
    }),
  ]),
  title: z.string().min(1).max(200).optional(),
  options: z.array(optionSchema).min(2).max(5),
  publish: z.array(
    z.strictObject({
      file: pathSchema,
      path: pathSchema,
      spoiler: z.boolean().optional(),
    }),
  ),
  remove: z.array(pathSchema),
  atHand: z.array(pathSchema).max(MAX_AT_HAND),
});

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
export function checkProposal(
  input: unknown,
):
  | { readonly ok: true; readonly proposal: Proposal }
  | { readonly ok: false; readonly problems: readonly string[] } {
  const parsed = proposalSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      problems: parsed.error.issues.map(
        (issue) => `${issue.path.join('.') || 'proposal'}: ${issue.message}`,
      ),
    };
  }
  const { publish, ...rest } = parsed.data;
  return {
    ok: true,
    proposal: {
      ...rest,
      publish: publish.map((p) => ({ ...p, spoiler: p.spoiler !== false })),
    },
  };
}

const WORKSPACE_CHANGES = new Set([
  'workspace_write',
  'workspace_edit',
  'workspace_move',
  'workspace_delete',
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
