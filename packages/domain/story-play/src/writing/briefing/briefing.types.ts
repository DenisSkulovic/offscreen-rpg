import type { StepPolicy } from '../../story/story-play.types.js';

/** What the Storyteller is told and allowed for one turn. */
export interface Briefing {
  readonly instructions: string;
  /** The first message of the turn. */
  readonly userInput: string;
  /** The work this step may spend. */
  readonly limits: StepPolicy;
}
