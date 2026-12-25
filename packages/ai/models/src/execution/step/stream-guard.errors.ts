export type StreamGuardReason =
  | 'second_invocation'
  | 'stopped'
  | 'event_limit'
  | 'text_limit'
  | 'metadata_limit'
  | 'raw_body_limit'
  | 'unsupported_part'
  | 'unmeasurable'
  | 'cancelled';

export class StreamGuardError extends Error {
  override readonly name = 'StreamGuardError';

  constructor(readonly code: StreamGuardReason) {
    super(code);
  }
}
