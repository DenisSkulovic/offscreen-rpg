import { z } from 'zod';
import {
  endingProposalSchema,
  proposalSchema,
  proposalShapeSchema,
  sealedProposalSchema,
  setupInputSchema,
  setupSchema,
  type Proposal,
  type SetupProposal,
} from './proposal.schema.js';
import type { Activity } from './shapes.schema.js';

type Checked<T> =
  | { readonly ok: true; readonly proposal: T }
  | {
      readonly ok: false;
      readonly problems: readonly string[];
      /** Present when only bounds failed, so the other checks can still be made. */
      readonly draft?: T;
    };

const ending = z.object({ ends: z.literal(true) });

/** SP-61, SP-62: a proposal that cannot publish is a correctable refusal naming its problems. */
export const checkProposal = (input: unknown): Checked<Proposal> =>
  checkBounds(
    ending.safeParse(input).success ? endingProposalSchema : proposalSchema,
    proposalShapeSchema,
    input,
  );

/** The same for what a setup step submits (SP-359, SP-380). */
export const checkSetup = (input: unknown): Checked<SetupProposal> =>
  checkBounds(setupSchema, setupInputSchema, input);

/** The proposal of a sealed attempt; none when what is stored is no proposal. */
export function readSealedProposal(stored: unknown): Proposal | undefined {
  return sealedProposalSchema.safeParse(stored).data;
}

/** The same of a sealed setup step. */
export function readSealedSetup(stored: unknown): SetupProposal | undefined {
  return setupSchema.safeParse(stored).data;
}

function checkBounds<T>(
  bounded: z.ZodType<T>,
  shape: z.ZodType<T>,
  input: unknown,
): Checked<T> {
  const parsed = bounded.safeParse(input);
  if (!parsed.success) {
    const shaped = shape.safeParse(input);
    return {
      ok: false,
      problems: parsed.error.issues.map(
        (issue) => `${issue.path.join('.') || 'proposal'}: ${issue.message}`,
      ),
      ...(shaped.success ? { draft: shaped.data } : {}),
    };
  }
  return { ok: true, proposal: parsed.data };
}

const SEARCHES = new Set(['library_search', 'library_list', 'passage_search']);
const WORKSPACE_CHANGES = new Set([
  'write_file',
  'edit_file',
  'move_file',
  'delete',
]);

/** SP-92: the activity the committed tool calls show; nothing is reported that did not happen. */
export function toActivity(calls: readonly string[]): Activity {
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
  return SEARCHES.has(last) ? 'researching' : 'reading';
}
