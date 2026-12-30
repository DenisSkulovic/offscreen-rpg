// SP-231: the input a publication leaves the next step, judged before the seal.
import { assembleModelContext, CONTEXT_CAPS } from '@offscreen/agents/turn';
import type { ConfigurationCapture } from '@offscreen/stories';
import { composeOrientation } from '@offscreen/storyteller';
import { LONGEST_SCENE } from '../../schemas/look.rules.js';
import type { Proposal } from '../../schemas/proposal.schema.js';
import {
  chosenOptionText,
  stepContext,
} from '../../story/step-context.mapper.js';

/** The limits the next step is told, as its policy gives them. */
export type NextPolicy = Parameters<typeof stepContext>[0]['policy'];

/** Stands for the latest passage's number; the passage after it then has the largest the database holds. */
const LONGEST_NUMBER = 2_147_483_646;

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
 * SP-231: whether the next step could carry this passage with these documents at hand, or, without
 * a passage, whether the first passage after a setup could carry them (SP-362). The input
 * is composed as the step composes it and judged by Agents' own context rule; the option with the
 * most bytes stands for the one the participant may choose, the longest number for the
 * passage's and the longest scene for the one it will keep (SP-397).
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
  passage: string | undefined,
): string[] {
  const { userInput } = composeOrientation(
    { instructions: '', hasSkills: false },
    stepContext({
      capture: next.capture,
      policy: next.policy,
      ...(passage === undefined
        ? { continuation: null, stage: 'opening-after-setup' }
        : {
            continuation: {
              latestPassage: passage || ' ',
              latestNumber: LONGEST_NUMBER,
              latestScene: LONGEST_SCENE,
              chosenOption: largestOption(options),
            },
          }),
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
  const bound = `bytes (the premise${passage === undefined ? '' : ', this passage'} and the documents at hand) and can take ${String(CONTEXT_CAPS.inputBytes)}; keep fewer or shorter documents at hand`;
  if (passage === undefined) {
    return [
      `atHand: the first passage would be given ${String(size)} ${bound}`,
    ];
  }
  return [
    `${next.atHand.length === 0 ? 'passage' : 'atHand'}: the next step would be given ${String(size)} ${bound}, or shorten the passage`,
  ];
}
