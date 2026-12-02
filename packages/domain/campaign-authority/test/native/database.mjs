// D04-E1-16.T02 native setup (test-harness only; NOT RUN against a database).
// Source: CONSTRUCTION.md sections 6 and 6.1. Implements A01-upgrade (admission) and A01-fresh
// (publication/custody). Never retries, resets or cleans a database; only the owned prefix scratch
// directory created here is removed. No process environment, no default URL: the caller passes the
// protected-target config and the guarded target.
import { createHash, randomUUID } from 'node:crypto';
import {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertTargetIdentity, GROUPS, leaseStillHeld } from './target.mjs';

export const D04_TAG = /^\d{4,}_campaign_authority_e1$/;
const TAG_PATTERN = /^[0-9]{4,}_[A-Za-z0-9_-]+$/;
const D04_TABLES = Object.freeze(['narrative_operation', 'narrative_campaign', 'narrative_scene']);
const D04_COUNT_SQL = Object.freeze({
  narrative_operation: 'SELECT count(*)::int AS n FROM public.narrative_operation',
  narrative_campaign: 'SELECT count(*)::int AS n FROM public.narrative_campaign',
  narrative_scene: 'SELECT count(*)::int AS n FROM public.narrative_scene',
});
const LEDGER_SQL = 'SELECT id,hash,created_at::text AS created_at FROM drizzle.__drizzle_migrations ORDER BY id ASC';
const IDENTITY_SQL = 'SELECT current_database() AS database, current_user AS "user", session_user AS "sessionUser", '
  + '(SELECT oid::text FROM pg_database WHERE datname = current_database()) AS oid, '
  + '(SELECT system_identifier::text FROM pg_control_system()) AS "systemIdentifier", '
  + "current_setting('server_encoding') AS encoding, inet_server_addr()::text AS \"serverAddr\"";
// fixed allowlisted table literals only (never interpolated from input)
const ROW_SQL = Object.freeze({
  user: 'SELECT to_jsonb(t)::text AS row_bytes FROM public."user" AS t WHERE id=$1',
  story: 'SELECT to_jsonb(t)::text AS row_bytes FROM public.story AS t WHERE id=$1',
  story_passage: 'SELECT to_jsonb(t)::text AS row_bytes FROM public.story_passage AS t WHERE id=$1',
  outbox: 'SELECT to_jsonb(t)::text AS row_bytes FROM public.outbox AS t WHERE id=$1',
});
const ROW_COUNT_SQL = Object.freeze({
  user: 'SELECT count(*)::int AS n FROM public."user"',
  story: 'SELECT count(*)::int AS n FROM public.story',
  story_passage: 'SELECT count(*)::int AS n FROM public.story_passage',
  outbox: 'SELECT count(*)::int AS n FROM public.outbox',
});
const SEED_SQL = Object.freeze({
  user: `INSERT INTO public."user" (id,name,email,email_verified,created_at,updated_at) VALUES ($1,'D04 upgrade sentinel',$2,true,'2020-01-02T03:04:05','2020-01-02T03:04:05')`,
  story: `INSERT INTO public.story (id,owner_id,source) VALUES ($1,$2,'d04-upgrade-test')`,
  story_passage: 'INSERT INTO public.story_passage (id,story_id,sequence) VALUES ($1,$2,1)',
  outbox: `INSERT INTO public.outbox (id,topic,operation_id,available_at,lease_id,delivered_at) VALUES ($1,'d04.upgrade.sentinel',$2,'2020-01-02T03:04:05Z',NULL,NULL)`,
});
const OLD_NAMES_SQL = "SELECT c.relname AS relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') ORDER BY c.relname";
const CATALOG_SQL = Object.freeze([
  'SELECT c.relname, c.oid::text AS oid, a.attnum, a.attname, format_type(a.atttypid,a.atttypmod) AS type, a.attnotnull, '
  + 'a.attidentity, a.attgenerated, pg_get_expr(d.adbin,d.adrelid) AS dflt FROM pg_attribute a '
  + 'JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace '
  + 'LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum '
  + "WHERE n.nspname='public' AND c.relname = ANY($1::text[]) AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum",
  'SELECT c.relname, k.conname, k.contype, pg_get_constraintdef(k.oid) AS def FROM pg_constraint k '
  + 'JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace '
  + "WHERE n.nspname='public' AND c.relname = ANY($1::text[]) ORDER BY c.relname,k.conname",
  "SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename = ANY($1::text[]) ORDER BY tablename,indexname",
]);
const FOREIGN_SCHEMA_SQL = 'SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace '
  + "WHERE n.nspname NOT IN ('pg_catalog','information_schema','public','drizzle') AND n.nspname NOT LIKE 'pg_toast%' "
  + "AND n.nspname NOT LIKE 'pg_temp%' AND c.relkind IN ('r','p','v','m','S','f')";

const completeReceipts = new WeakSet();

export class SetupRefusalError extends Error {
  constructor(code, detail) {
    super(detail ? `native setup refused: ${code} (${detail})` : `native setup refused: ${code}`);
    this.name = 'SetupRefusalError';
    this.code = code;
  }
}
const refuse = (code, detail) => new SetupRefusalError(code, detail);
const sha = (data) => createHash('sha256').update(data).digest('hex');
const jsonSha = (value) => sha(JSON.stringify(value));
const idx4 = (i) => String(i).padStart(4, '0');

function regularFile(path, code) {
  let st;
  try { st = lstatSync(path); } catch { throw refuse(code, 'missing file'); }
  if (st.isSymbolicLink() || !st.isFile()) throw refuse(code, 'not a regular file');
  return st;
}

// Local read-only equivalent of check-history validateHistory + inventory (no production import).
export function inspectHistory(folder, mode) {
  if (mode !== 'full' && mode !== 'prefix') throw refuse('bad-history', 'mode');
  let top;
  try { top = lstatSync(folder); } catch { throw refuse('bad-history', 'folder missing'); }
  if (top.isSymbolicLink() || !top.isDirectory()) throw refuse('bad-history', 'folder not a directory');
  const journalPath = join(folder, 'meta', '_journal.json');
  regularFile(journalPath, 'bad-history');
  const journalBytes = readFileSync(journalPath);
  let journal;
  try { journal = JSON.parse(journalBytes.toString('utf8')); } catch { throw refuse('bad-history', 'journal json'); }
  if (!journal || typeof journal !== 'object' || !Array.isArray(journal.entries) || journal.entries.length === 0
    || journal.dialect !== 'postgresql' || typeof journal.version !== 'string') throw refuse('bad-history', 'journal shape');
  const tags = new Set();
  const files = [];
  let previousWhen = 0;
  journal.entries.forEach((entry, i) => {
    if (!entry || entry.idx !== i || typeof entry.tag !== 'string' || !TAG_PATTERN.test(entry.tag)
      || Number.parseInt(entry.tag.slice(0, 4), 10) !== i
      || !Number.isSafeInteger(entry.when) || entry.when <= previousWhen || typeof entry.breakpoints !== 'boolean') {
      throw refuse('bad-history', `entry ${i}`);
    }
    previousWhen = entry.when;
    if (tags.has(entry.tag)) throw refuse('duplicate-entry', `entry ${i}`);
    tags.add(entry.tag);
    const sqlPath = join(folder, `${entry.tag}.sql`);
    regularFile(sqlPath, 'bad-history');
    files.push({ idx: i, tag: entry.tag, when: entry.when, sqlSha: sha(readFileSync(sqlPath)) });
  });
  const d04 = journal.entries.filter((e) => D04_TAG.test(e.tag));
  if (mode === 'full') {
    if (d04.length === 0) throw refuse('bad-history', 'missing D04 tag');
    if (d04.length > 1) throw refuse('duplicate-entry', 'D04 tag');
    if (!D04_TAG.test(journal.entries[journal.entries.length - 1].tag)) throw refuse('bad-history', 'D04 tag not terminal');
  } else if (d04.length !== 0) {
    throw refuse('wrong-prefix', 'prefix contains D04 tag');
  }
  const snapshots = {};
  const allowedTop = new Set(['meta', ...files.map((f) => `${f.tag}.sql`)]);
  for (const name of readdirSync(folder)) if (!allowedTop.has(name)) throw refuse('bad-history', 'extra file');
  const metaStat = lstatSync(join(folder, 'meta'));
  if (metaStat.isSymbolicLink() || !metaStat.isDirectory()) throw refuse('bad-history', 'meta not a directory');
  for (const name of readdirSync(join(folder, 'meta'))) {
    if (name === '_journal.json') continue;
    const m = /^(\d{4})_snapshot\.json$/.exec(name);
    if (!m || Number(m[1]) >= journal.entries.length) throw refuse('bad-history', 'extra snapshot');
    regularFile(join(folder, 'meta', name), 'bad-history');
    snapshots[Number(m[1])] = sha(readFileSync(join(folder, 'meta', name)));
  }
  const d04Index = mode === 'full' ? journal.entries.length - 1 : null;
  if (mode === 'full' && snapshots[d04Index - 1] === undefined) throw refuse('bad-history', 'predecessor terminal snapshot absent');
  const inventory = { entries: files.map((f) => [f.idx, f.tag, f.when, f.sqlSha]), snapshots };
  return Object.freeze({
    journal, files, snapshots, d04Index, journalSha: sha(journalBytes), inventorySha: jsonSha(inventory),
  });
}

export function buildPrefixFolder(source, history, tmpRoot = tmpdir()) {
  if (history.d04Index === null || history.d04Index < 1) throw refuse('wrong-prefix', 'no prefix to build');
  const dir = mkdtempSync(join(tmpRoot, 'd04-prefix-'));
  try {
    chmodSync(dir, 0o700);
    mkdirSync(join(dir, 'meta'), { mode: 0o700 });
    const header = {};
    for (const key of Object.keys(history.journal)) header[key] = key === 'entries' ? history.journal.entries.slice(0, history.d04Index) : history.journal[key];
    writeFileSync(join(dir, 'meta', '_journal.json'), `${JSON.stringify(header, null, 2)}\n`, { mode: 0o600 });
    for (const f of history.files.slice(0, history.d04Index)) {
      writeFileSync(join(dir, `${f.tag}.sql`), readFileSync(join(source, `${f.tag}.sql`)), { mode: 0o600 });
      const snap = join(source, 'meta', `${idx4(f.idx)}_snapshot.json`);
      if (existsSync(snap)) writeFileSync(join(dir, 'meta', `${idx4(f.idx)}_snapshot.json`), readFileSync(snap), { mode: 0o600 });
    }
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  return dir;
}

async function checkpoint(t) {
  await leaseStillHeld(t.client);
  const result = await t.client.query(IDENTITY_SQL);
  assertTargetIdentity(t.manifest, { ...result.rows[0], group: t.lease.group });
}

const rows = async (t, text, values) => (await t.client.query(text, values)).rows;
const one = async (t, text, values) => {
  const r = await rows(t, text, values);
  if (r.length !== 1) throw refuse('wrong-sentinel', 'expected exactly one row');
  return r[0];
};

async function readLedger(t) {
  const r = await rows(t, LEDGER_SQL);
  return r.map((x) => ({ id: x.id, hash: x.hash, created_at: x.created_at }));
}

function assertLedgerPrefix(ledger, files) {
  if (ledger.length !== files.length) throw refuse('ledger-modified', 'length');
  let prev = 0;
  ledger.forEach((row, i) => {
    if (!Number.isSafeInteger(row.id) || row.id <= prev) throw refuse('ledger-modified', 'id');
    prev = row.id;
    if (row.hash !== files[i].sqlSha) throw refuse('ledger-modified', 'hash');
    if (row.created_at !== String(files[i].when)) throw refuse('ledger-modified', 'created_at');
  });
}

async function d04State(t) {
  const reg = await one(t, "SELECT to_regclass('public.narrative_operation')::text AS a, to_regclass('public.narrative_campaign')::text AS b, to_regclass('public.narrative_scene')::text AS c");
  const present = [reg.a, reg.b, reg.c];
  if (present.every((v) => v === null)) return { present: false, counts: null };
  if (present.some((v) => v === null)) throw refuse('wrong-prefix', 'partial D04 relations');
  const counts = {};
  for (const name of D04_TABLES) counts[name] = (await one(t, D04_COUNT_SQL[name])).n;
  return { present: true, counts };
}

async function catalogOf(t, names) {
  const parts = [];
  for (const sql of CATALOG_SQL) parts.push(await rows(t, sql, [names]));
  return jsonSha(parts);
}

const noFixtureSchema = async (t) => {
  if ((await one(t, FOREIGN_SCHEMA_SQL)).n !== 0) throw refuse('unsafe-reuse', 'foreign schema relations present');
};

function guardedParts(guardedTarget, group) {
  if (!GROUPS.includes(group)) throw refuse('missing-receipt', 'group');
  if (!guardedTarget || !guardedTarget.client || !guardedTarget.lease || !guardedTarget.manifest) {
    throw refuse('unsafe-reuse', 'guarded target incomplete');
  }
  if (guardedTarget.lease.group !== group || guardedTarget.manifest.group !== group) throw refuse('unsafe-reuse', 'group mismatch');
  return { client: guardedTarget.client, lease: guardedTarget.lease, manifest: guardedTarget.manifest };
}

function identityBlock(m) {
  return { group: m.group, dbName: m.dbName, dbOid: m.dbOid, systemIdentifier: m.systemIdentifier, sourceSha: m.sourceSha, buildHash: m.buildHash };
}

const setupRuns = new WeakSet(); // a guarded target (one fresh database) is set up at most once

export async function applySelectedHistory(config, guardedTarget, group, migrationsFolder, deps = {}) {
  const t = guardedParts(guardedTarget, group);
  if (!config || typeof config.connectionString !== 'string') throw refuse('unsafe-reuse', 'protected-target config required');
  if (setupRuns.has(guardedTarget)) throw refuse('unsafe-reuse', 'target already set up; no retry or reuse');
  setupRuns.add(guardedTarget);
  const apply = deps.applyMigrations
    ?? (await import('@offscreen/db/migrate')).applyMigrations; // loaded here, never at module top level
  const upgrade = group === 'admission';
  const full = inspectHistory(migrationsFolder, 'full');
  let scratch;
  try {
    await checkpoint(t);
    if ((await one(t, "SELECT to_regclass('drizzle.__drizzle_migrations')::text AS l, "
      + "(SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')) AS n")).l !== null) {
      throw refuse('unsafe-reuse', 'ledger already present');
    }
    if ((await one(t, "SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')")).n !== 0) {
      throw refuse('unsafe-reuse', 'public tables present');
    }
    const recheckFull = async () => {
      if (inspectHistory(migrationsFolder, 'full').inventorySha !== full.inventorySha) throw refuse('bad-history', 'inventory changed');
    };
    if (!upgrade) return await freshInstall(t, config, apply, full, migrationsFolder, group, recheckFull);

    scratch = buildPrefixFolder(migrationsFolder, full, deps.tmpRoot);
    const stScratch = lstatSync(scratch);
    if (!stScratch.isDirectory() || (stScratch.mode & 0o777) !== 0o700) throw refuse('wrong-prefix', 'scratch not exclusively owned 0700');
    const prefix = inspectHistory(scratch, 'prefix');
    const prefixFiles = full.files.slice(0, full.d04Index);
    if (prefix.files.length !== prefixFiles.length
      || prefix.files.some((f, i) => f.tag !== prefixFiles[i].tag || f.sqlSha !== prefixFiles[i].sqlSha || f.when !== prefixFiles[i].when)) {
      throw refuse('wrong-prefix', 'prefix does not match full history');
    }
    // 1. prefix upgrade
    await checkpoint(t);
    await apply(config, scratch);
    if (inspectHistory(scratch, 'prefix').inventorySha !== prefix.inventorySha) throw refuse('wrong-prefix', 'prefix inventory changed');
    await recheckFull();
    await checkpoint(t);
    const ledgerPrefix = await readLedger(t);
    assertLedgerPrefix(ledgerPrefix, prefixFiles);
    if ((await d04State(t)).present) throw refuse('wrong-prefix', 'D04 relations present after prefix');
    await noFixtureSchema(t);
    const oldNames = (await rows(t, OLD_NAMES_SQL)).map((r) => r.relname);
    const catalogBefore = await catalogOf(t, oldNames);
    // 2. legacy sentinels (real committed tx, bound parameters)
    const U = `d04-upgrade-${t.lease.nonce}`;
    const ids = { user: U, story: randomUUID(), story_passage: randomUUID(), outbox: randomUUID() };
    const operationId = randomUUID();
    await checkpoint(t);
    try {
      await t.client.query('BEGIN');
      await t.client.query(SEED_SQL.user, [ids.user, `${U}@example.test`]);
      await t.client.query(SEED_SQL.story, [ids.story, ids.user]);
      await t.client.query(SEED_SQL.story_passage, [ids.story_passage, ids.story]);
      await t.client.query(SEED_SQL.outbox, [ids.outbox, operationId]);
      await leaseStillHeld(t.client);
      await t.client.query('COMMIT');
    } catch (error) {
      try { await t.client.query('ROLLBACK'); } catch { /* connection owned by guard; fail closed below */ }
      throw error;
    }
    const rowDigest = async () => {
      const out = {};
      for (const name of Object.keys(ROW_SQL)) {
        out[name] = { count: (await one(t, ROW_COUNT_SQL[name])).n, digest: sha((await one(t, ROW_SQL[name], [ids[name]])).row_bytes) };
      }
      return out;
    };
    const rowsBefore = await rowDigest();
    if (Object.values(rowsBefore).some((r) => r.count !== 1)) throw refuse('wrong-sentinel', 'unexpected legacy row count');
    const joined = await one(t, 'SELECT count(*)::int AS n FROM public.story s JOIN public."user" u ON u.id = s.owner_id JOIN public.story_passage p ON p.story_id = s.id WHERE s.id=$1 AND u.id=$2 AND p.id=$3',
      [ids.story, ids.user, ids.story_passage]);
    if (joined.n !== 1) throw refuse('wrong-sentinel', 'owner/story FK join');
    const ledgerSeeded = await readLedger(t);
    assertLedgerPrefix(ledgerSeeded, prefixFiles);
    if ((await d04State(t)).present) throw refuse('wrong-sentinel', 'D04 relations present after seed');
    // 3. full folder upgrade, then repeat
    await checkpoint(t);
    await apply(config, migrationsFolder);
    await recheckFull();
    await checkpoint(t);
    const ledgerFull = await readLedger(t);
    assertLedgerPrefix(ledgerFull, full.files);
    if (jsonSha(ledgerFull.slice(0, ledgerSeeded.length)) !== jsonSha(ledgerSeeded)) throw refuse('ledger-modified', 'old entries changed');
    if (ledgerFull.length !== ledgerSeeded.length + 1) throw refuse('duplicate-entry', 'not exactly one appended row');
    const stateFull = await d04State(t);
    if (!stateFull.present || Object.values(stateFull.counts).some((n) => n !== 0)) throw refuse('wrong-prefix', 'D04 tables absent or not empty');
    await noFixtureSchema(t);
    const rowsAfter = await rowDigest();
    if (jsonSha(rowsAfter) !== jsonSha(rowsBefore)) throw refuse('row-modified', 'legacy rows changed by upgrade');
    const catalogAfter = await catalogOf(t, oldNames);
    if (catalogAfter !== catalogBefore) throw refuse('wrong-prefix', 'old catalog changed');
    await checkpoint(t);
    await apply(config, migrationsFolder);
    await recheckFull();
    await checkpoint(t);
    const ledgerRepeat = await readLedger(t);
    if (jsonSha(ledgerRepeat) !== jsonSha(ledgerFull)) throw refuse('duplicate-entry', 'repeat changed ledger');
    const stateRepeat = await d04State(t);
    if (JSON.stringify(stateRepeat) !== JSON.stringify(stateFull)) throw refuse('wrong-prefix', 'repeat changed D04 state');
    const rowsRepeat = await rowDigest();
    if (jsonSha(rowsRepeat) !== jsonSha(rowsBefore)) throw refuse('row-modified', 'legacy rows changed by repeat');
    if ((await catalogOf(t, oldNames)) !== catalogBefore) throw refuse('wrong-prefix', 'old catalog changed by repeat');
    const receipt = Object.freeze({
      kind: 'A01-upgrade', complete: true, guard: identityBlock(t.manifest), d04Tag: full.files[full.d04Index].tag, d04Index: full.d04Index,
      prefixInventorySha: prefix.inventorySha, fullInventorySha: full.inventorySha, journalSha: full.journalSha,
      ledger: { original: { count: ledgerPrefix.length, digest: jsonSha(ledgerPrefix) }, seeded: { count: ledgerSeeded.length, digest: jsonSha(ledgerSeeded) },
        appended: { count: ledgerFull.length, digest: jsonSha(ledgerFull) }, repeat: { count: ledgerRepeat.length, digest: jsonSha(ledgerRepeat) } },
      legacyRows: { before: rowsBefore, after: rowsAfter, repeat: rowsRepeat },
      catalog: { oldBefore: catalogBefore, oldAfter: catalogAfter, d04AbsentBefore: true, d04CountsAfter: stateFull.counts },
    });
    completeReceipts.add(receipt);
    return receipt;
  } finally {
    // owned scratch only, after the migration client (closed inside applyMigrations) is done
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
}

async function freshInstall(t, config, apply, full, folder, group, recheckFull) {
  await noFixtureSchema(t);
  await checkpoint(t);
  await apply(config, folder);
  await recheckFull();
  await checkpoint(t);
  const ledger = await readLedger(t);
  assertLedgerPrefix(ledger, full.files);
  const state = await d04State(t);
  if (!state.present || Object.values(state.counts).some((n) => n !== 0)) throw refuse('wrong-prefix', 'D04 relations absent or not empty');
  await noFixtureSchema(t);
  const names = (await rows(t, OLD_NAMES_SQL)).map((r) => r.relname);
  const catalog = await catalogOf(t, names);
  await checkpoint(t);
  await apply(config, folder);
  await recheckFull();
  await checkpoint(t);
  const repeat = await readLedger(t);
  if (jsonSha(repeat) !== jsonSha(ledger)) throw refuse('duplicate-entry', 'repeat changed ledger');
  if (JSON.stringify(await d04State(t)) !== JSON.stringify(state)) throw refuse('wrong-prefix', 'repeat changed D04 state');
  if ((await catalogOf(t, names)) !== catalog) throw refuse('wrong-prefix', 'catalog changed by repeat');
  const receipt = Object.freeze({
    kind: 'A01-fresh', complete: true, guard: identityBlock(t.manifest), d04Tag: full.files[full.d04Index].tag, d04Index: full.d04Index,
    fullInventorySha: full.inventorySha, journalSha: full.journalSha,
    ledger: { applied: { count: ledger.length, digest: jsonSha(ledger) }, repeat: { count: repeat.length, digest: jsonSha(repeat) } },
    catalog: { digest: catalog, d04Counts: state.counts },
  });
  completeReceipts.add(receipt);
  return receipt;
}

// Step 4: fixture DDL only after the complete setup receipt for this group exists.
export async function installFixtureDdl(guardedTarget, group, receipt, ddlPath) {
  const t = guardedParts(guardedTarget, group);
  const want = group === 'admission' ? 'A01-upgrade' : 'A01-fresh';
  if (!receipt || !completeReceipts.has(receipt) || receipt.complete !== true || receipt.kind !== want) throw refuse('missing-receipt', want);
  const ddl = readFileSync(ddlPath ?? new URL('../fixture/ddl.sql', import.meta.url), 'utf8');
  await checkpoint(t);
  await t.client.query(ddl);
  await checkpoint(t);
  return Object.freeze({ fixtureDdlSha: sha(ddl), installed: true });
}
