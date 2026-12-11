// Test-only preload: with OFFSCREEN_TEST_CRASH set, the built server meets an unhandled failure
// two seconds after it starts. The message is a marker the record must never contain.
class SecretFailure extends Error {}

const kind = process.env['OFFSCREEN_TEST_CRASH'];
if (kind === 'reject') {
  setTimeout(() => {
    void Promise.reject(new SecretFailure('secret detail'));
  }, 2000);
} else if (kind === 'throw') {
  setTimeout(() => {
    throw new SecretFailure('secret detail');
  }, 2000);
}
