import type { GenerationScript, WireScript } from '@offscreen/models/execution';

/** What a scripted provider answers: a request, and its record of a generation. */
export interface ScriptedAnswers {
  readonly script: WireScript;
  readonly generation: GenerationScript;
}
