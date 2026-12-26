import type { LocalToolBinding } from '@offscreen/agents/composition';
import type { EditionRef } from '@offscreen/document-collections';
import type { RunningAttempt } from '../story/running-attempt.types.js';
import type { Mode, StepPolicy } from '../story/story-play.types.js';

/** What the step's captured configuration and policy give its tools. */
export interface BriefedToolContext {
  /** The story's own Library as of the step's base. */
  readonly own: EditionRef;
  /** The reference Libraries of the capture, each at its captured edition. */
  readonly references: readonly (EditionRef & { readonly alias: string })[];
  /** The skills of the captured profile revision; skill tools exist only when there are some (SP-54). */
  readonly skillVersionIds: readonly string[];
  /** The limits the next step is told: what a passage offers next must fit them. */
  readonly nextPolicy: Pick<StepPolicy, 'steps' | 'toolCalls' | 'tokens'>;
  /** The attempt's mode, fixed at admission, so that no call reads it again. */
  readonly mode: Mode;
}

/** A file of the workspace the Storyteller has read, and how it stood then; times are ISO 8601. */
export interface FileRead {
  readonly path: string;
  readonly readAt: string;
  readonly modifiedAtRead: string;
  readonly scope?: string;
}

/** The turn a tool is bound to. */
export interface ToolScope extends BriefedToolContext {
  readonly attempt: RunningAttempt;
  readonly signal: AbortSignal;
  /** The files read, by path: those given to the call that runs. */
  readonly filesRead: Map<string, FileRead>;
}

/** A tool of the Storyteller, or a group of them, bound anew for each model step and tool call. */
export interface StoryTool {
  bind(scope: ToolScope): Promise<LocalToolBinding[]>;
}
