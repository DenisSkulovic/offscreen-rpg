import type { PreparedText } from '@offscreen/text-versioning/store';

export interface CurrentFile {
  readonly path: string;
  readonly revision: number;
  readonly textId: string;
  readonly byteLength: number;
  readonly createdAt: Date;
}

/** A path's new text, or its deletion when `text` is absent. */
export type Change =
  { path: string; text: PreparedText } | { path: string; text?: undefined };

/** The call a write is made by: it is recorded with its revisions in one transaction. */
export interface WriteCall {
  readonly storyId: string;
  readonly stepId: string;
  readonly attemptId: string;
  readonly effectKey: string;
  readonly tool: string;
  readonly inputDigest: string;
}
