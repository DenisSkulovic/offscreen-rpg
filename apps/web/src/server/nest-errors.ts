/** Re-export shared Nest transport errors for server readers. */
export {
  NestProtocolError,
  NestTransientError,
} from '@/src/shared/api/nest-errors';

/** Valid v1 owner mismatch (409 web_owner_changed). Never carries a replacement tag. */
export class NestOwnerChangedError extends Error {
  readonly kind = 'owner_changed' as const;

  constructor(message = 'Web owner changed') {
    super(message);
    this.name = 'NestOwnerChangedError';
  }
}

/** The caller's own signal aborted the read; distinct from deadline or upstream failure. */
export class NestAbortedError extends Error {
  readonly kind = 'aborted' as const;

  constructor(message = 'Nest request aborted by caller') {
    super(message);
    this.name = 'NestAbortedError';
  }
}
