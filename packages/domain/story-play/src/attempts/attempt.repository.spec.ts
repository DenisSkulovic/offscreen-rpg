// Specification: an admitted attempt's whole life: one execution, permission to go on, its end and the
// report of it (SP-45, SP-46, SP-50, SP-64, SP-80 to SP-85, SP-175, SP-202, SP-207, SP-224, SP-227).
// Usage is its fake and the rows are scripted; the locks are proved in the integration suites.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { AttemptRepository } from './attempt.repository.js';

it('SP-116 the pass takes non-final attempts least recently examined first, ties by id', async () => {
  const { db, statements } = scriptedDatabase([
    { statement: 'from "story_attempt" where' },
  ]);
  await new AttemptRepository(db, () => new Date()).listUnfinished(5);
  const select = statements[0]?.text ?? '';
  assert.match(
    select,
    /order by "story_attempt"\."recovery_examined_at" asc, "story_attempt"\."id" asc limit/,
  );
  assert.match(select, /"story_attempt"\."state" in \(/);
});
