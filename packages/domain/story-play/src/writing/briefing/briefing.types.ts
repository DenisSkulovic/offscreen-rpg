import type { StepSource } from '@offscreen/model-execution';
import type { StepPolicy } from '../../story/story-play.types.js';

/** What the Storyteller is told and allowed for one turn. */
export interface Briefing {
  readonly instructions: string;
  /** The first message of the turn. */
  readonly userInput: string;
  /** What the two texts are made of, by identity (SP-475). */
  readonly instructionIds: StepSource['instructionIds'];
  /** The work this step may spend. */
  readonly limits: StepPolicy;
}
