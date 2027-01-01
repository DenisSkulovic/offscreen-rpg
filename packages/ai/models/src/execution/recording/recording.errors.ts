/** No unused recorded answer names the digest of a request, so a replay has nothing to give (MOD-207). */
export class RecordingMissError extends Error {
  override readonly name = 'RecordingMissError';

  constructor(readonly requestSha256: string) {
    super(`no recorded answer for the request ${requestSha256}`);
  }
}
