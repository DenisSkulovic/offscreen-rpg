// Per-story execution mode on dual development runtime: quotes, persistence, invoker routing.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  quoteCommand,
  quoteLaunch,
  type LaunchSelection,
} from '../../src/commands/quotes.js';
import { launchStory } from '../../src/commands/launch.js';
import { readStoryExecutionMode } from '../../src/commands/story-execution-mode.js';
import { databaseSponsoredFunding } from '../../src/execution/database-sponsored-funding.js';
import { readSyntheticFunding } from '../../src/execution/synthetic-funding.js';
import { storyPlayRuntime } from '../../src/execution/story-authority.js';
import {
  KEYS,
  POLICY,
  createHarness,
  type Harness,
} from './launch-admission.harness.js';
import { LIVE_POLICY } from './live-activate.harness.js';

let scriptedHarness: Harness;

function dualAuthority(fundedAccountId: string) {
  const syntheticFunding = readSyntheticFunding({
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    STORY_SYNTHETIC_FUNDING: 'enabled',
    STORY_SYNTHETIC_FUNDING_ACCOUNTS: fundedAccountId,
  })!;
  return {
    live: {
      policy: LIVE_POLICY,
      funding: databaseSponsoredFunding(),
      liveAuthority: undefined,
    },
    scripted: {
      policy: POLICY,
      funding: syntheticFunding,
      liveAuthority: undefined,
    },
  };
}

const dualRuntime = storyPlayRuntime({
  deployment: 'development-poc',
  scriptedRuntimeConfigured: true,
});

before(async () => {
  scriptedHarness = await createHarness();
});
after(async () => {
  await scriptedHarness?.close();
});

function customSelection(
  who: Awaited<ReturnType<Harness['player']>>,
  executionMode?: 'live' | 'scripted',
): LaunchSelection {
  return {
    kind: 'custom',
    premise: 'A bell under the tide.',
    profilePin: who.pin,
    ...(executionMode === undefined ? {} : { executionMode }),
  };
}

test('default launch quote refuses when only scripted authority is configured', async () => {
  const who = await scriptedHarness.player();
  const authority = dualAuthority(who.accountId);
  const result = await quoteLaunch(
    scriptedHarness.db,
    {
      authority: { scripted: authority.scripted },
      storyRuntime: dualRuntime,
      keys: KEYS,
      release: scriptedHarness.release,
    },
    who.actor,
    customSelection(who, undefined),
  );
  assert.deepEqual(result, {
    status: 'refused',
    code: 'execution_mode_unavailable',
  });
});

test('dual runtime quotes default to live and honor an explicit scripted request', async () => {
  const who = await scriptedHarness.player();
  const authority = dualAuthority(who.accountId);
  const base = {
    authority,
    storyRuntime: dualRuntime,
    keys: KEYS,
    release: scriptedHarness.release,
  };
  const live = await quoteLaunch(
    scriptedHarness.db,
    base,
    who.actor,
    customSelection(who, undefined),
  );
  assert.equal(live.status, 'quoted', JSON.stringify(live));
  assert.equal(live.effectiveSelection.executionMode, 'live');
  assert.equal(
    live.phaseCaps.initialization,
    LIVE_POLICY.initialization.capMicrousd,
  );
  const scripted = await quoteLaunch(
    scriptedHarness.db,
    base,
    who.actor,
    customSelection(who, 'scripted'),
  );
  assert.equal(scripted.status, 'quoted', JSON.stringify(scripted));
  assert.equal(scripted.effectiveSelection.executionMode, 'scripted');
  assert.equal(
    scripted.phaseCaps.initialization,
    POLICY.initialization.capMicrousd,
  );
});

test('a scripted launch pins execution mode for later reads', async () => {
  const who = await scriptedHarness.player();
  const authority = dualAuthority(who.accountId);
  const launchDeps = scriptedHarness.deps({ authority, storyRuntime: dualRuntime });
  const q = await quoteLaunch(
    scriptedHarness.db,
    {
      authority,
      storyRuntime: dualRuntime,
      keys: KEYS,
      release: scriptedHarness.release,
    },
    who.actor,
    customSelection(who, 'scripted'),
  );
  assert.equal(q.status, 'quoted');
  const launch = await launchStory(
    scriptedHarness.db,
    launchDeps,
    who.actor,
    {
      launchId: q.launchId,
      selection: q.effectiveSelection,
      quoteToken: q.quoteToken,
      openingPolicy: 'continue',
    },
  );
  assert.equal(launch.status, 'admitted', JSON.stringify(launch));
  await scriptedHarness.db.transaction(async (tx) => {
    assert.deepEqual(await readStoryExecutionMode(tx, launch.storyId), {
      ok: true,
      mode: 'scripted',
    });
  });
  const [row] = await scriptedHarness.rows<{ execution_mode: string }>(
    `select execution_mode::text as execution_mode from story_play_admission
     where story_id = $1 and base_sequence = 0`,
    [launch.storyId],
  );
  assert.equal(row?.execution_mode, 'scripted');
});

test('command quotes follow the persisted story mode on dual runtime', async () => {
  const who = await scriptedHarness.player();
  const authority = dualAuthority(who.accountId);
  const launchDeps = scriptedHarness.deps({ authority, storyRuntime: dualRuntime });
  const q = await quoteLaunch(
    scriptedHarness.db,
    {
      authority,
      storyRuntime: dualRuntime,
      keys: KEYS,
      release: scriptedHarness.release,
    },
    who.actor,
    customSelection(who, 'scripted'),
  );
  assert.equal(q.status, 'quoted', JSON.stringify(q));
  const launch = await launchStory(
    scriptedHarness.db,
    launchDeps,
    who.actor,
    {
      launchId: q.launchId,
      selection: q.effectiveSelection,
      quoteToken: q.quoteToken,
      openingPolicy: 'continue',
    },
  );
  assert.equal(launch.status, 'admitted', JSON.stringify(launch));

  const quoted = await quoteCommand(
    scriptedHarness.db,
    { authority, storyRuntime: dualRuntime, keys: KEYS },
    who.actor,
    launch.storyId,
    {
      purpose: 'opening-start',
      commandKey: randomUUID(),
      tuple: { expectedFoundationId: randomUUID() },
    },
  );
  assert.ok('quoteToken' in quoted, JSON.stringify(quoted));
  assert.equal(
    quoted.phaseCaps.opening,
    POLICY.opening.capMicrousd,
    'opening quote must use the scripted story policy',
  );
});