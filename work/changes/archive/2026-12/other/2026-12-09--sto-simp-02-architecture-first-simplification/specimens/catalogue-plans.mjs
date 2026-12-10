// STO-SIMP-02 A5 specimen: catalogue query plans on a synthetic dataset.
// Disposable PostgreSQL only (DB_TEST_ADMIN_URL). Evidence, not production code.
// Run after `tsc -p tsconfig.test.json` in the Storyteller package:
//   node <this file> <storyteller package dir>
import { createRequire } from 'node:module';
import path from 'node:path';
const W = path.resolve(process.argv[2] ?? '.');
const pg = createRequire(path.join(W, 'package.json'))('pg');
const { provision } = await import(`${W}/build/test/fixtures/postgres.js`);
const st = await import(`${W}/build/src/index.js`);

const fx = await provision();
const admin = new URL(process.env.DB_TEST_ADMIN_URL);
admin.pathname = new URL(fx.migratorUrl).pathname;
const c = new pg.Client({ connectionString: admin.toString() });
await c.connect();
const PROFILES = Number(process.env.PROFILES ?? 200000);
const t0 = Date.now();
// Four built-ins first (oldest), then custom profiles by 50,000 users; 5% public,
// 1 to 3 revisions each, an OWNER per custom profile, 10% with a second member.
await c.query(`
insert into storyteller_profile (id, kind, builtin_key, is_public, is_archived, created_at)
select gen_random_uuid(), case when g <= 4 then 'builtin' else 'custom' end,
       case when g <= 4 then 'bi-' || g end, g > 4 and g % 20 = 0, g > 4 and g % 50 = 0,
       timestamptz '2026-01-01' + g * interval '1 second'
from generate_series(1, ${PROFILES}) g`);
await c.query(`
insert into storyteller_profile_revision (id, profile_id, revision, name, description, body, body_sha256, created_by)
select gen_random_uuid(), p.id, r, 'Profile', '', 'Narrate plainly.', repeat('a', 64), 'seed'
from storyteller_profile p, generate_series(1, 1 + (abs(hashtext(p.id::text)) % 3)) r`);
await c.query(`
insert into storyteller_profile_member (profile_id, user_id, role)
select id, 'user-' || (row_number() over (order by created_at) % 50000), 'OWNER'
from storyteller_profile where kind = 'custom'`);
await c.query(`
insert into storyteller_profile_member (profile_id, user_id, role)
select id, 'user-' || ((row_number() over (order by created_at) + 7) % 50000), 'READER'
from storyteller_profile where kind = 'custom' and abs(hashtext(id::text)) % 10 = 0
on conflict do nothing`);
await c.query('analyze');
await c.query(
  'vacuum (analyze) storyteller_profile, storyteller_profile_revision, storyteller_profile_member',
);
const counts = (
  await c.query(`select
  (select count(*) from storyteller_profile) profiles,
  (select count(*) from storyteller_profile_revision) revisions,
  (select count(*) from storyteller_profile_member) members`)
).rows[0];
console.log('dataset', counts, `seeded in ${Date.now() - t0} ms`);

// Capture the exact SQL the two catalogue reads send.
const pool = fx.runtime.$client;
const captured = [];
pool.on('acquire', (client) => {
  if (client.__cap) return;
  client.__cap = true;
  const q = client.query.bind(client);
  client.query = (...args) => {
    const first = args[0];
    const text = typeof first === 'string' ? first : first.text;
    const values = Array.isArray(args[1]) ? args[1] : first.values;
    if (/storyteller_profile/.test(text)) captured.push({ text, values });
    return q(...args);
  };
});
const actor = 'user-123';
const sel1 = await st.listSelectableProfiles(fx.runtime, actor);
const all1 = await st.listProfiles(fx.runtime, actor);
let cur = all1.nextCursor;
let deep;
for (let i = 0; i < 40 && cur; i += 1) {
  deep = await st.listProfiles(fx.runtime, actor, { cursor: cur });
  cur = deep.nextCursor;
}
console.log(
  'pages',
  sel1.items.length,
  all1.items.length,
  deep?.items.length,
  'captured',
  captured.length,
);

async function explain(label, { text, values }) {
  for (let i = 0; i < 3; i += 1) await c.query({ text, values });
  const plan = (
    await c.query({
      text: `explain (analyze, buffers, format text) ${text}`,
      values,
    })
  ).rows.map((r) => r['QUERY PLAN']);
  const usesIdx = plan.some((l) =>
    l.includes('storyteller_profile_created_at_id_idx'),
  );
  const exec = plan.find((l) => l.startsWith('Execution Time'));
  console.log(`\n## ${label}: index used=${usesIdx}; ${exec}`);
  console.log(plan.slice(0, 14).join('\n'));
}
const queries = {
  'listSelectableProfiles first page': captured[0],
  'listProfiles first page': captured[1],
  'listProfiles page 41': captured.at(-1),
};
const union = {
  text: `select p.id, p.created_at, r.id as head_id, p.kind, p.builtin_key, r.name, r.description, r.presentation, r.creative_defaults
from (
  select p.* from storyteller_profile p where p.kind = 'builtin' and not p.is_archived
  union all
  select p.* from storyteller_profile_member m join storyteller_profile p on p.id = m.profile_id
  where m.user_id = $1 and m.role = 'OWNER' and p.kind = 'custom' and not p.is_archived
) p
join storyteller_profile_revision r on r.profile_id = p.id
 and r.revision = (select max(h.revision) from storyteller_profile_revision h where h.profile_id = p.id)
order by p.created_at, p.id limit 51`,
  values: [actor],
};
queries['specimen only: selectable as UNION ALL of built-ins and owned'] =
  union;
console.log('\nSQL listSelectableProfiles:', captured[0].text);
for (const [k, q] of Object.entries(queries))
  await explain(`${k} (with index)`, q);
await c.query('begin');
await c.query('drop index storyteller_profile_created_at_id_idx');
for (const [k, q] of Object.entries(queries))
  await explain(`${k} (index dropped in a rolled-back transaction)`, q);
await c.query('rollback');
await c.end();
await fx.cleanup();
