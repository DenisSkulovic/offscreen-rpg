// What has become of a call that a case does not await, so that a call that never ends fails the case at once.

export function watch(call: Promise<unknown>) {
  let state: 'waiting' | 'answered' | 'failed' = 'waiting';
  let answer: unknown;
  let error: unknown;
  call.then(
    (value) => {
      state = 'answered';
      answer = value;
    },
    (reason: unknown) => {
      state = 'failed';
      error = reason;
    },
  );
  return {
    state: () => state,
    answer: () => answer,
    error: () => error,
  };
}
