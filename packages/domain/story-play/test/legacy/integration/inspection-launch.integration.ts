// W6-10 G02: the inspection opt-in and the held opening through the real launch transaction.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
// Flat file name on purpose: `test:integration` does not look into subfolders.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { inspectionConfigSchema } from '../../../src/legacy/inspection/config.js';
import { inspectionLaunchDeps } from '../../../src/legacy/inspection/launch.js';
import { readWorkbench } from '../../../src/legacy/inspection/workbench.js';
import {
  createHarness,
  type Harness,
  type Player,
} from './launch-admission.harness.js';

let h: Harness;
before(async () => {
  h = await createHarness();
  // The harness role mirrors `game_runtime` on a fixed table list; add the inspection two and the
  // tables the manifest's admitted-configuration read selects from (the same grants game_runtime holds).
  const admin = await h.superuser();
  try {
    const { rows } = await admin.query<{ statement: string }>(
      `select format('grant %s on table public.%I to usage_composition_runtime',
                     privilege_type, table_name) as statement
         from information_schema.role_table_grants
        where grantee = 'game_runtime' and table_schema = 'public'
          and table_name in ('story_diagnostic_designation', 'story_diagnostic_access',
                             'skill_version', 'storyteller_profile_revision_skill',
                             'storyteller_profile_revision', 'story_configuration',
                             'story_configuration_reference')`,
    );
    for (const row of rows) {
      await admin.query(row.statement);
    }
  } finally {
    await admin.end();
  }
});
after(async () => {
  await h.close();
});

const inspectorOnly = (player: Player) =>
  inspectionConfigSchema.parse({
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    DEV_INSPECTORS: player.actor.userId,
  });

const designations = () =>
  h.rows<{ storyId: string; userId: string; grantedBy: string }>(
    `select story_id as "storyId", user_id as "userId", granted_by as "grantedBy"
       from story_diagnostic_designation order by created_at`,
  );

const everything = async () => ({
  ...(await h.counts()),
  designations: (await designations()).length,
});

test('an inspect launch outside development-poc is refused and writes no rows', async () => {
  const player = await h.player();
  const quoted = await h.quote(player, { inspect: true });
  const before = await everything();
  for (const deployment of [undefined, 'staging', 'production']) {
    const cfg = inspectionConfigSchema.parse({
      OFFSCREEN_DEPLOYMENT: deployment,
    });
    assert.deepEqual(
      await h.launch(player, quoted, inspectionLaunchDeps(cfg)),
      { status: 'refused', code: 'inspection_not_permitted' },
      deployment ?? 'undefined',
    );
  }
  assert.deepEqual(await everything(), before);
});

test('an inspect launch by a non-inspector is refused and writes no rows', async () => {
  const player = await h.player();
  const other = await h.player();
  const quoted = await h.quote(player, { inspect: true });
  const before = await everything();
  assert.deepEqual(
    await h.launch(player, quoted, inspectionLaunchDeps(inspectorOnly(other))),
    { status: 'refused', code: 'inspection_not_permitted' },
    h.errors.join(),
  );
  assert.deepEqual(await everything(), before);
});

test('an inspector gets one designation, and replaying the launch adds none', async () => {
  const player = await h.player();
  const cfg = inspectorOnly(player);
  const quoted = await h.quote(player, { inspect: true });
  const before = (await designations()).length;
  const first = await h.launch(player, quoted, inspectionLaunchDeps(cfg));
  assert.ok(
    first.status === 'admitted',
    `${JSON.stringify(first)} ${h.errors.join()}`,
  );
  const second = await h.launch(player, quoted, inspectionLaunchDeps(cfg));
  assert.ok(second.status === 'replayed', JSON.stringify(second));
  assert.equal(second.storyId, first.storyId);

  const rows = await designations();
  assert.equal(rows.length, before + 1);
  assert.deepEqual(rows.at(-1), {
    storyId: first.storyId,
    userId: player.actor.userId,
    grantedBy: player.actor.userId,
  });
  const workbench = await readWorkbench(h.db, cfg, player.actor, {
    storyId: first.storyId,
    requestCorrelation: 'req-launched',
  });
  assert.equal(workbench.kind, 'ok');
});

test('a held opening is refused for a non-inspector and allowed for an inspector', async () => {
  const player = await h.player();
  const other = await h.player();
  const quoted = await h.quote(player);
  const before = await everything();
  const hold = { openingPolicy: 'hold' };
  for (const cfg of [inspectionConfigSchema.parse({}), inspectorOnly(other)]) {
    assert.deepEqual(
      await h.launch(player, quoted, inspectionLaunchDeps(cfg), hold),
      { status: 'refused', code: 'hold_not_permitted' },
      h.errors.join(),
    );
  }
  assert.deepEqual(await everything(), before);

  const allowed = await h.launch(
    player,
    quoted,
    inspectionLaunchDeps(inspectorOnly(player)),
    hold,
  );
  assert.equal(allowed.status, 'admitted', h.errors.join());
});
