/** One of Usage's locks was not granted within its limit: the transaction is refused with `busy` (USG-313). */
export class LockWaitOver extends Error {
  constructor(cause: unknown) {
    super('a lock of Usage was not granted in time', { cause });
  }
}
