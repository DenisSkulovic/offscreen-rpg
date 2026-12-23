export type StarterReleaseErrorCode =
  'release-incomplete' | 'release-mismatch' | 'release-unrecorded';

export class StarterReleaseError extends Error {
  readonly code: StarterReleaseErrorCode;

  constructor(code: StarterReleaseErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = 'StarterReleaseError';
    this.code = code;
  }
}
