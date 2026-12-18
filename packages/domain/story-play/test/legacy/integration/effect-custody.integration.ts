// WVW-R02 T04: persisted effect rows of the composed writer. A settled read keeps its result,
// and a mutation call records a receipt only for what it applied.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { WorkspaceFilesystem } from '@mastra/core/workspace';
import { Client } from 'pg';
import { z } from 'zod';
import { createFence } from '../../../src/legacy/writing/attempts/fence.js';
import { createReadFence } from '../../../src/legacy/writing/attempts/read-fence.js';
import { workingFilesystem } from '../../../src/legacy/workspace/filesystem.js';
import {
  effectiveDocuments,
  toWorkingPath,
} from '../../../src/legacy/workspace/views.js';
import { splitMountPath } from '../../../src/legacy/workspace/move.js';
import { composeWriter } from '../../../src/legacy/writing/compose.js';
import { withTransaction } from '../../fixtures/db-override.js';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import { alice, key, seedStory, replaceExecutor } from '../../fixtures/rows.js';
import {
  injectWrite,
  profileWithSkills,
  startAttempt,
  type StartedAttempt,
} from '../../fixtures/scripted-writer.js';

let fx: StoryPlayFixture;
let admin: Client;

before(async () => {
  fx = await provision();
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
});
after(async () => {
  await admin.end().catch(() => undefined);
  await fx.cleanup();
});

interface Faults {
  /** Runs once, between the tool's own checks and the provider's write. */
  beforeWrite?: () => Promise<void>;
  /** The next write commits and its acknowledgement is lost. */
  loseAcknowledgement?: boolean;
  /** Runs once, after the next read of the tool's own preparation. */
  afterRead?: () => Promise<void>;
}

/** The composed writer over the real working provider, with faults at its write. */
async function writer() {
  const pin = await profileWithSkills(fx.runtime, alice.userId, [], key());
  const story = await seedStory(fx, { pin, openingPolicy: 'hold' });
  const started = await startAttempt(fx, story);
  const identity = {
    storyId: started.storyId,
    userId: started.userId,
    attemptId: started.attemptId,
    executorRef: started.executorRef,
  };
  const fence = createFence(identity);
  const readFence = createReadFence(identity);
  const faults: Faults = {};
  /** Counts the transactions of one write: the base capture, then the mutation. */
  let lose: number | undefined;
  const db = withTransaction(fx.runtime, async (run) => {
    const result = await fx.runtime.transaction(run);
    if (lose !== undefined && (lose -= 1) === 0) {
      lose = undefined;
      throw new Error('connection lost at commit');
    }
    return result;
  });
  const mission = await composeWriter({
    purpose: 'opening',
    db,
    storyId: started.storyId,
    setId: started.setId,
    fence,
    readFence,
    context: {
      profileBody: 'p',
      missionContext: 'm',
      direction: 'd',
      atHand: [],
    },
    filesystemFor: (area, invocation, disclose) => {
      const real = workingFilesystem({
        db,
        storyId: started.storyId,
        setId: started.setId,
        area,
        fence,
        readFence,
        invocation,
        ...(disclose && { disclose }),
      });
      const writeFile: WorkspaceFilesystem['writeFile'] = async (...args) => {
        const { beforeWrite, loseAcknowledgement } = faults;
        delete faults.beforeWrite;
        delete faults.loseAcknowledgement;
        await beforeWrite?.();
        if (loseAcknowledgement) {
          lose = 2;
        }
        await real.writeFile(...args);
      };
      const readFile: WorkspaceFilesystem['readFile'] = async (...args) => {
        const body = await real.readFile(...args);
        const { afterRead } = faults;
        delete faults.afterRead;
        await afterRead?.();
        return body;
      };
      return new Proxy(real, {
        get: (target, property) => {
          if (property === 'writeFile') {
            return writeFile;
          }
          return property === 'readFile'
            ? readFile
            : (Reflect.get(target, property) as unknown);
        },
      });
    },
    readOnlyMounts: () => ({}),
    grep: () => Promise.resolve({ matches: [], incomplete: null }),
    research: {
      search: () => Promise.resolve({ items: [] }),
      history: () => Promise.resolve({ versions: [] }),
    },
    seal: () => Promise.resolve({ sealed: 'unused' }),
    resolveDocument: async (path) => {
      const mount = splitMountPath(path);
      const rest = mount && toWorkingPath(mount.rest);
      if (mount === undefined || rest === undefined || rest === '') {
        return undefined;
      }
      const [doc] = await fx.runtime.transaction(async (tx) => {
        await readFence(tx);
        return effectiveDocuments(tx, started.setId, mount.area, {
          path: rest,
        });
      });
      return (
        doc && {
          scope: `working:${mount.area}`,
          documentId: doc.documentId,
          revision: doc.revision,
        }
      );
    },
  });
  const run = async (
    name: string,
    input: Record<string, unknown>,
    effectKey: string = randomUUID(),
  ) => {
    const { outcome } = await mission.bindings.invoke(name, input, {
      effectKey,
      signal: AbortSignal.timeout(15_000),
    });
    return { outcome, effectKey };
  };
  return { started, faults, run };
}

const effectRowSchema = z.object({
  tool_name: z.string(),
  status: z.string(),
  receipt_ref: z.string().nullable(),
  result_digest: z.string().nullable(),
  served_observations: z.unknown(),
});

const rowOf = async (started: StartedAttempt, effectKey: string) => {
  const { rows } = await admin.query(
    `select tool_name, status, receipt_ref, result_digest, served_observations
       from story_play_tool_effect where attempt_id = $1 and effect_key = $2`,
    [started.attemptId, effectKey],
  );
  return rows[0] === undefined ? undefined : effectRowSchema.parse(rows[0]);
};

const storyFile = { path: '/story/a.md' };
const edit = (oldString: string, newString: string) => ({
  ...storyFile,
  old_string: oldString,
  new_string: newString,
});

test('a settled read keeps its result: changed source, other intent and later refusal leave the row', async () => {
  const w = await writer();
  await w.run('write_file', { ...storyFile, content: 'first\n' });
  const read = await w.run('read_file', storyFile);
  const original = await rowOf(w.started, read.effectKey);
  assert.equal(original?.status, 'ok');
  const held = { kind: 'recoverable', code: 'effect-held' };

  await injectWrite(fx.runtime, w.started, storyFile.path, 'second\n');
  assert.deepEqual(
    (await w.run('read_file', storyFile, read.effectKey)).outcome,
    held,
  );
  assert.deepEqual(
    (await w.run('read_file', { ...storyFile, limit: 1 }, read.effectKey))
      .outcome,
    held,
  );
  await w.run('delete', storyFile);
  const missing = await w.run('read_file', storyFile, read.effectKey);
  assert.equal(missing.outcome.kind, 'recoverable');
  assert.deepEqual(await rowOf(w.started, read.effectKey), original);
});

test('a recoverably refused read settles on a retry with the same identity', async () => {
  const w = await writer();
  const first = await w.run('read_file', storyFile);
  assert.equal(first.outcome.kind, 'recoverable');
  assert.equal(
    (await rowOf(w.started, first.effectKey))?.status,
    'recoverable',
  );
  await w.run('write_file', { ...storyFile, content: 'now here\n' });
  const retry = await w.run('read_file', storyFile, first.effectKey);
  assert.equal(retry.outcome.kind, 'ok', JSON.stringify(retry.outcome));
  const row = await rowOf(w.started, first.effectKey);
  assert.ok(row, 'effect row');
  assert.equal(row.status, 'ok');
  assert.ok(Array.isArray(row.served_observations));
  assert.equal(row.served_observations.length, 1);
});

test('an edit records a receipt only when applied; its preparation reads record no success', async () => {
  const w = await writer();
  await w.run('write_file', { ...storyFile, content: 'alpha\n' });
  await w.run('read_file', storyFile);

  const unmatched = await w.run('edit_file', edit('absent', 'x'));
  assert.ok(
    unmatched.outcome.kind === 'recoverable' &&
      unmatched.outcome.code === 'no-change' &&
      /not found/i.test(unmatched.outcome.detail ?? ''),
    JSON.stringify(unmatched.outcome),
  );
  const refused = await rowOf(w.started, unmatched.effectKey);
  assert.deepEqual(
    [refused?.tool_name, refused?.status, refused?.receipt_ref],
    ['edit_file', 'recoverable', null],
  );
  assert.deepEqual(
    [refused?.result_digest, refused?.served_observations],
    [null, null],
  );

  // Mastra drops the read record after any edit it answers with text, so the unmatched edit
  // spent the permission: nothing applies until the file is read again.
  const spent = await w.run('edit_file', edit('alpha', 'omega'));
  assert.deepEqual(spent.outcome, {
    kind: 'recoverable',
    code: 'read-required',
  });
  assert.equal((await rowOf(w.started, spent.effectKey))?.receipt_ref, null);
  await w.run('read_file', storyFile);

  const applied = await w.run('edit_file', edit('alpha', 'omega'));
  assert.equal(applied.outcome.kind, 'ok');
  const receipted = await rowOf(w.started, applied.effectKey);
  assert.deepEqual(
    [receipted?.status, receipted?.receipt_ref],
    ['ok', applied.effectKey],
  );

  // A competing write lands after Mastra's checks: the provider's compare-and-swap refuses.
  await w.run('read_file', storyFile);
  w.faults.beforeWrite = () =>
    injectWrite(fx.runtime, w.started, storyFile.path, 'omega, changed\n');
  const stale = await w.run('edit_file', edit('omega', 'alpha'));
  assert.deepEqual(stale.outcome, { kind: 'recoverable', code: 'stale-file' });
  const staleRow = await rowOf(w.started, stale.effectKey);
  assert.deepEqual(
    [staleRow?.status, staleRow?.receipt_ref],
    ['recoverable', null],
  );

  await w.run('read_file', storyFile);
  w.faults.loseAcknowledgement = true;
  const lost = await w.run('edit_file', edit('changed', 'kept'));
  assert.equal(lost.outcome.kind, 'unknown', JSON.stringify(lost.outcome));
  const committed = await rowOf(w.started, lost.effectKey);
  assert.deepEqual(
    [committed?.status, committed?.receipt_ref],
    ['ok', lost.effectKey],
  );
});

test('an executor replaced before the refusal is recorded gets a denial and no row', async () => {
  const w = await writer();
  await w.run('write_file', { ...storyFile, content: 'alpha\n' });
  await w.run('read_file', storyFile);
  // Replaced after the unmatched edit has read the body, so only the last fence can see it.
  w.faults.afterRead = () =>
    replaceExecutor({
      fx,
      storyId: w.started.storyId,
      attemptId: w.started.attemptId,
      owner: { userId: w.started.userId },
    });
  const refused = await w.run('edit_file', edit('absent', 'x'));
  assert.equal(w.faults.afterRead, undefined, 'the preparation read ran');
  assert.deepEqual(refused.outcome, {
    kind: 'denied',
    code: 'authority-denied',
    effect: 'none',
  });
  assert.equal(await rowOf(w.started, refused.effectKey), undefined);
});
