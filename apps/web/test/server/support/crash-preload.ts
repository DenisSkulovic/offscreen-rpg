// Test-only preload. With OFFSCREEN_TEST_LOSE_API set, SIGUSR2 takes the API's address away from
// the built server, and gives it back the next time.
// With OFFSCREEN_TEST_CRASH set, the built server meets an unhandled failure
// when it receives SIGUSR2, sent once it is ready. The message is a marker the record must never
// contain.
export class SecretFailure extends Error {
  override name = 'SecretFailure';
}

const address = process.env.API_INTERNAL_URL;
if (process.env.OFFSCREEN_TEST_LOSE_API === '1') {
  process.on('SIGUSR2', () => {
    process.env.API_INTERNAL_URL =
      process.env.API_INTERNAL_URL === address ? 'lost' : address;
    process.stdout.write('API address changed\n');
  });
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
