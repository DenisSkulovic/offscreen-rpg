// Test-only preload: with OFFSCREEN_TEST_CRASH set, the built server meets an unhandled failure
// when it receives SIGUSR2, sent once it is ready. The message is a marker the record must never
// contain.
export class SecretFailure extends Error {
  override name = 'SecretFailure';
}

/** Holds the promise whose rejection nobody handles. */
const abandoned: Promise<never>[] = [];
const kind = process.env.OFFSCREEN_TEST_CRASH;
if (kind === 'reject' || kind === 'throw') {
  process.on('SIGUSR2', () => {
    if (kind === 'reject') {
      abandoned.push(Promise.reject(new SecretFailure('secret detail')));
    } else {
      throw new SecretFailure('secret detail');
    }
  });
}
