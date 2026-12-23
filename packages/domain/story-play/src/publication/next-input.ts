// SP-231: the input a publication leaves the next step, checked before the seal.
import { createSnapshotReadServices } from '@offscreen/document-collections';
import { assembleModelContext, CONTEXT_CAPS } from '@offscreen/agents/turn';
import type { Tx } from '@offscreen/db';
import {
  type ConfigurationCapture,
  createStoryTransactionServices,
} from '@offscreen/stories';
import { composeOrientation } from '@offscreen/storyteller';
import type { Proposal } from '../schemas/proposal.js';
import { chosenOptionText, stepContext } from '../step-context.js';

const { captures } = createStoryTransactionServices();

const content = createSnapshotReadServices();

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
  const listed = await content.exactReads.listDocumentsByPathAt(tx, {
    ref: library,
    path,
    limit: 1,
    authorize,
  });
  const found = listed.kind === 'ok' ? listed.documents[0] : undefined;
  if (found === undefined) {
    return '';
  }
  const read = await content.exactReads.readDocumentAt(tx, {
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
export function nextStepProblems(
  next: {
    readonly capture: Pick<ConfigurationCapture, 'direction' | 'references'>;
    readonly policy: NextPolicy;
    readonly atHand: readonly {
      readonly path: string;
      readonly text: string;
    }[];
  },
  options: Proposal['options'],
  passage: string,
): string[] {
  const { userInput } = composeOrientation(
    { instructions: '', hasSkills: false },
    stepContext({
      capture: next.capture,
      policy: next.policy,
      continuation: {
        latestPassage: passage || ' ',
        chosenOption: largestOption(options),
      },
      atHand: next.atHand,
    }),
  );
  const context = assembleModelContext({
    instructions: ' ',
    userInput,
  });
  if (context.ok || context.code !== 'text-too-large') {
    return [];
  }
  const size = Buffer.byteLength(userInput);
  return [
    `${next.atHand.length === 0 ? 'passage' : 'atHand'}: the next step would be given ${String(size)} bytes (the premise, this passage and the documents at hand) and can take ${String(CONTEXT_CAPS.inputBytes)}; keep fewer or shorter documents at hand, or shorten the passage`,
  ];
}

/** Reads what the next step would be given and asks the rule about it. */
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
  const capture = await captures.readForAdmission(tx, library.storyId);
  const atHand = [];
  for (const path of new Set(proposal.atHand)) {
    const text = await textAfter(
      tx,
      library,
      { proposal, files: texts.files },
      path,
    );
    atHand.push({ path, text });
  }
  return nextStepProblems(
    { capture, policy: library.nextPolicy, atHand },
    proposal.options,
    texts.passage,
  );
}
