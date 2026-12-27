import {
  proposalSchema,
  sealedProposalSchema,
  submitInputSchema,
  type Proposal,
} from './proposal.schema.js';
import type { Activity } from './shapes.schema.js';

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
      ...(shaped.success ? { draft: shaped.data } : {}),
    };
  }
  return { ok: true, proposal: parsed.data };
}

/** The proposal of a sealed attempt; none when what is stored is no proposal. */
export function readSealedProposal(stored: unknown): Proposal | undefined {
  return sealedProposalSchema.safeParse(stored).data;
}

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
  return last === 'library_search' || last === 'library_list'
    ? 'researching'
    : 'reading';
}
