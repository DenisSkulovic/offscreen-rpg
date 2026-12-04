export type TextRevisionRef = Readonly<{
  format: 'text-v2';
  textId: string;
  generation: number;
  revisionId: string;
}>;

export type TextRevision = Readonly<{
  ref: TextRevisionRef;
  parent: TextRevisionRef | null;
  text: string;
}>;

export type TextVersioningErrorCode =
  | 'invalid-input'
  | 'too-large'
  | 'missing'
  | 'corrupt'
  | 'identity-conflict'
  | 'busy'
  | 'unavailable'
  | 'internal';

const ERROR_MESSAGES: Readonly<Record<TextVersioningErrorCode, string>> = {
  'invalid-input': 'Text versioning input is invalid.',
  'too-large': 'Text versioning input exceeds a size limit.',
  missing: 'Text versioning revision is missing.',
  corrupt: 'Text versioning stored data is corrupt.',
  'identity-conflict': 'Text versioning identity conflicts with an existing revision.',
  busy: 'Text versioning is busy.',
  unavailable: 'Text versioning storage is unavailable.',
  internal: 'Text versioning failed internally.',
};

export class TextVersioningError extends Error {
  readonly code: TextVersioningErrorCode;

  constructor(code: TextVersioningErrorCode) {
    super(ERROR_MESSAGES[code]);
    this.name = 'TextVersioningError';
    this.code = code;
  }
}

export const REF_FORMAT = 'text-v2' as const;
export const RECORD_FORMAT = 'offscreen.text-revision.v2' as const;
export const MAX_HEADER_BYTES = 256;
export const MAX_TEXT_BYTES = 524_288;
export const MAX_LOGICAL_BYTES = 1_048_576;

/** Adaptive encoding and delta reconstruction: the anchor may lie at most this many generations back. */
export const MAX_ANCHOR_DISTANCE = 31;
