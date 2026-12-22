// SP-231: the input a publication leaves the next step, checked before the seal.
import {
  listDocumentsByPathAt,
  readDocumentAt,
} from '@offscreen/document-collections';
import { assembleModelContext, CONTEXT_CAPS } from '@offscreen/agents/turn';
import type { Tx } from '@offscreen/db';
import { readCaptureForAdmission } from '@offscreen/stories';
import { composeOrientation } from '@offscreen/storyteller';
import type { Proposal } from '../schemas/proposal.js';
import {
  chosenOptionText,
  STEP_MISSION,
  stepContext,
} from '../step-context.js';

/** The text a document at hand would have after this publication. */
async function textAfter(
  tx: Tx,
  library: { readonly collectionId: string; readonly edition: number },
  publication: {
    readonly proposal: Proposal;
    readonly files: ReadonlyMap<string, string>;
  },
  path: string,
): Promise<string> {
  const published = publication.proposal.publish.find((p) => p.path === path);
  if (published !== undefined) {
    return publication.files.get(published.file) ?? '';
  }
  const authorize = () => Promise.resolve();
  const listed = await listDocumentsByPathAt(tx, {
    ref: library,
    path,
    limit: 1,
    authorize,
  });
  const found = listed.kind === 'ok' ? listed.documents[0] : undefined;
  if (found === undefined) {
    return '';
  }
  const read = await readDocumentAt(tx, {
    ref: library,
    documentId: found.documentId,
    versionId: found.versionId,
    authorize,
  });
  return read.kind === 'ok' ? read.text : '';
}

/** The limits the next step is told, as its policy gives them. */
export type NextPolicy = Parameters<typeof stepContext>[0]['policy'];

/** The longest option the participant may choose, as the next step would be told it. */
function largestOption(options: Proposal['options']): string {
  return options
    .map(chosenOptionText)
    .reduce(
      (a, b) => (Buffer.byteLength(b) > Buffer.byteLength(a) ? b : a),
      ' ',
    );
}

/**
 * SP-231: whether the next step could carry this passage with these documents at hand. The input
 * is composed as the step composes it and judged by Agents' own context rule; the option with the
 * most bytes stands for the one the participant may choose.
 */
export async function nextInputProblems(
  tx: Tx,
  library: {
    readonly storyId: string;
    readonly collectionId: string;
    readonly edition: number;
    readonly nextPolicy: NextPolicy;
  },
  proposal: Proposal,
  texts: {
    readonly passage: string;
    readonly files: ReadonlyMap<string, string>;
  },
): Promise<string[]> {
  const { storyId } = library;
  const capture = await readCaptureForAdmission(tx, storyId);
  const atHand = [];
  for (const path of new Set(proposal.atHand)) {
    const text = await textAfter(
      tx,
      library,
      { proposal, files: texts.files },
      path,
    );
    atHand.push({ path, title: path, versionId: storyId, text });
  }
  const { userInput } = composeOrientation(
    { instructions: '', hasSkills: false },
    stepContext({
      capture,
      policy: library.nextPolicy,
      continuation: {
        latestPassage: texts.passage || ' ',
        chosenOption: largestOption(proposal.options),
      },
      atHand,
    }),
  );
  const context = assembleModelContext({
    instructions: ' ',
    mission: STEP_MISSION,
    userInput,
  });
  if (context.ok || context.code !== 'text-too-large') {
    return [];
  }
  // Agents' rule counts the mission with the input.
  const size = Buffer.byteLength(STEP_MISSION) + Buffer.byteLength(userInput);
  return [
    `${proposal.atHand.length === 0 ? 'passage' : 'atHand'}: the next step would be given ${String(size)} bytes (the premise, this passage and the documents at hand) and can take ${String(CONTEXT_CAPS.missionInputBytes)}; keep fewer or shorter documents at hand, or shorten the passage`,
  ];
}
