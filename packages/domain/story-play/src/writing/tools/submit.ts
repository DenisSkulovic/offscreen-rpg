import { createHash } from 'node:crypto';
import type { ObserveEffect } from '@offscreen/agents/composition';
import type { Invocation } from '../tool-effects/records.js';
import type { SealOperation } from '../compose.js';
import {
  sealProposal,
  type SealContext,
} from '../../publication/submit-proposal.js';

const TOOL_VERSION = '1';

/**
 * The `deps.seal` of one attempt's writer mission: `submit_proposal` is `sealProposal`, a
 * terminal write bound by `composeWriterMission`. The caller builds it per attempt from the
 * identity it already holds (the composition's `WriterDeps` carries no attempt).
 */
export function submitProposalOperation(ctx: SealContext): SealOperation {
  return (proposal, signal, observe: ObserveEffect, effectKey) => {
    if (effectKey.length === 0) {
      throw new RangeError('effectKey must not be empty');
    }
    const invocation: Invocation = {
      effectKey,
      intentSha256: createHash('sha256')
        .update(`submit_proposal\n${JSON.stringify(proposal)}`, 'utf8')
        .digest('hex'),
      toolName: 'submit_proposal',
      toolVersion: TOOL_VERSION,
      observe: (o) => {
        if (o.kind === 'known-applied') {
          observe({ kind: 'known-applied', receiptRef: effectKey });
        } else if (o.kind === 'known-no-effect') {
          observe({ kind: 'known-no-effect' });
        }
      },
    };
    return sealProposal(ctx, proposal, invocation, signal);
  };
}
