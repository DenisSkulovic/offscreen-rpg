import { and, desc, eq } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import {
  readTexts,
  StoryErased,
  type PreparedText,
  storyTexts,
} from '../text.js';
import { storyWorkspaceRevision } from '../db/tables/records.js';
import { normalize } from '../workspace/files.js';
import { PASSAGE_UNITS, type Proposal } from '../schemas/proposal.js';

async function workspaceText(
  tx: Executor,
  storyId: string,
  stepId: string,
  path: string,
): Promise<string> {
  const [rev] = await tx
    .select({ textId: storyWorkspaceRevision.textId })
    .from(storyWorkspaceRevision)
    .where(
      and(
        eq(storyWorkspaceRevision.stepId, stepId),
        eq(storyWorkspaceRevision.path, normalize(path)),
      ),
    )
    .orderBy(desc(storyWorkspaceRevision.revision))
    .limit(1);
  const text =
    rev?.textId == null
      ? undefined
      : (await readTexts(tx, storyId, [rev.textId])).get(rev.textId);
  if (text?.state === 'erased') {
    throw new StoryErased(storyId);
  }
  if (text?.state !== 'present') {
    throw new Error(`sealed proposal file ${path} is not readable`);
  }
  return text.text;
}

/** The sealed proposal's texts, read and encoded before the transaction so no codec work runs under a lock. */
export interface SealedTexts {
  readonly passage: PreparedText;
  readonly files: ReadonlyMap<string, string>;
}

/** The passage's text and each published file's, by the name the proposal gives the file. */
export async function readProposalTexts(
  db: Executor,
  step: { readonly id: string; readonly storyId: string },
  proposal: Proposal,
) {
  const read = (path: string) => workspaceText(db, step.storyId, step.id, path);
  const files = new Map<string, string>();
  for (const p of proposal.publish) {
    files.set(p.file, await read(p.file));
  }
  const passage =
    'file' in proposal.passage
      ? await read(proposal.passage.file)
      : proposal.passage.text;
  return { passage, files };
}

export async function readSealedTexts(
  db: Executor,
  step: { readonly id: string; readonly storyId: string },
  proposal: Proposal,
): Promise<SealedTexts> {
  const { passage, files } = await readProposalTexts(db, step, proposal);
  if (passage.length > PASSAGE_UNITS) {
    // SP-194 also binds a passage given as a workspace file; nothing is stored.
    throw new Error('the sealed passage exceeds the passage length limit');
  }
  return { passage: await storyTexts.prepareText(passage), files };
}
