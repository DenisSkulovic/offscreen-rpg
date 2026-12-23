import assert from 'node:assert/strict';

export const nextTurn = () =>
  new Promise<void>((resolve) => setImmediate(resolve));

/** Whether `promise` has settled once everything already due has run. */
export async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  const mark = () => {
    done = true;
  };
  void promise.then(mark, mark);
  await nextTurn();
  return done;
}

export async function eventually(
  check: () => boolean | Promise<boolean>,
): Promise<void> {
  for (let tries = 0; ; tries += 1) {
    if (await check()) {
      return;
    }
    if (tries === 100) {
      assert.fail('condition not reached');
    }
    await nextTurn();
  }
}
