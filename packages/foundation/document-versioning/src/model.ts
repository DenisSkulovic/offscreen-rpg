export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export type RevisionRef = Readonly<{
  documentId: string;
  revisionId: string;
  generation: number;
}>;

export type Content =
  | Readonly<{ kind: 'markdown'; body: string }>
  | Readonly<{ kind: 'json'; schemaId: string; data: JsonValue }>;

export type RevisionRecord = Readonly<{
  format: 'offscreen.document-revision.v1';
  documentId: string;
  generation: number;
  parent: RevisionRef | null;
  content: Content;
}>;

export type DocumentVersioningErrorCode =
  | 'invalid-input'
  | 'too-large'
  | 'parent-mismatch'
  | 'incompatible-content'
  | 'missing'
  | 'identity-conflict'
  | 'corrupt'
  | 'busy'
  | 'unavailable';

const ERROR_MESSAGES: Readonly<Record<DocumentVersioningErrorCode, string>> = {
  'invalid-input': 'Document versioning input is invalid.',
  'too-large': 'Document versioning input exceeds a size limit.',
  'parent-mismatch': 'Document versioning parent does not match.',
  'incompatible-content': 'Document versioning content is incompatible.',
  missing: 'Document versioning revision is missing.',
  'identity-conflict': 'Document versioning identity conflicts with an existing revision.',
  corrupt: 'Document versioning stored data is corrupt.',
  busy: 'Document versioning is busy.',
  unavailable: 'Document versioning storage is unavailable.',
};

export class DocumentVersioningError extends Error {
  readonly code: DocumentVersioningErrorCode;

  constructor(code: DocumentVersioningErrorCode) {
    super(ERROR_MESSAGES[code]);
    this.name = 'DocumentVersioningError';
    this.code = code;
  }
}

// Contract section 3 limits.
export const MAX_LOGICAL_RECORD_BYTES = 1_048_576;
export const MAX_MARKDOWN_UTF8_BYTES = 524_288;
export const MAX_JSON_DEPTH = 64;
export const MAX_JSON_NODES_PLUS_KEYS = 100_000;
export const RECORD_FORMAT = 'offscreen.document-revision.v1' as const;

/** Adaptive encoding and delta reconstruction: anchor may lie at most this many generations back. */
export const MAX_ANCHOR_DISTANCE = 31;