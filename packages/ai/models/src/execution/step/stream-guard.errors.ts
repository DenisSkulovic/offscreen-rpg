export type StreamGuardReason =
  | 'invalid-caps'
  | 'second-invocation'
  | 'stopped'
  | 'event-limit'
  | 'text-limit'
  | 'metadata-limit'
  | 'raw-body-limit'
  | 'unsupported-part'
  | 'unmeasurable'
  | 'cancelled';

export class StreamGuardError extends Error {
  readonly code: StreamGuardReason;
  constructor(code: StreamGuardReason, detail?: string) {
    super(detail === undefined ? code : `${code}: ${detail}`);
    this.name = 'StreamGuardError';
    this.code = code;
  }
}
