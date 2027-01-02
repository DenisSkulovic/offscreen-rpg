// What one look at an open subscription costs PostgreSQL (SP-491). Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test, vi } from 'vitest';
import { provision, type Harness } from '../fixtures/harness.js';

let h: Harness;

beforeAll(async () => {
  h = await provision({});
});
afterAll(async () => {
  await h.cleanup();
});

/** The first word of each statement the pool's connections are asked from now on. */
function statementsOf({ db }: Harness): () => string[] {
  const asked: { mock: { calls: readonly unknown[][] } }[] = [];
  const watched = new WeakSet();
  db.$client.on('acquire', (client) => {
    if (!watched.has(client)) {
      watched.add(client);
      asked.push(vi.spyOn(client, 'query'));
    }
  });
  return () =>
    asked.flatMap(({ mock }) =>
      mock.calls.map(([query]) => {
        const text =
          typeof query === 'object' && query !== null && 'text' in query
            ? query.text
            : query;
        return String(text).split(' ', 1).join('').toLowerCase();
      }),
    );
}

test('SP-491 SP-101 one look at an open subscription asks PostgreSQL one statement, with no transaction', async () => {
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, 1);
  const leave = new AbortController();
  const opened = await h.services.progress.subscribe(
    { userId: owner.userId },
    storyId,
    leave.signal,
    () => Promise.resolve(true),
  );
  assert.ok(!('refused' in opened));
  const notices = opened[Symbol.asyncIterator]();
  const statements = statementsOf(h);

  h.services.progress.announce(storyId);
  const told = await notices.next();

  assert.deepEqual(told, { done: false, value: { storyId } });
  assert.deepEqual(statements(), ['select']);
  leave.abort();
});
