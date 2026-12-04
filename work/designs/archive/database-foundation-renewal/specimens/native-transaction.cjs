/* DB-D01: driver-level diagnostic against installed Drizzle CJS. No PostgreSQL. */
'use strict';
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { resolve, dirname, join } = require('node:path');

// Run from the repository root; resolve the production DB workspace's dependencies.
const requireDb = createRequire(resolve('packages/foundation/db/package.json'));
const { Pool } = requireDb('pg');
const { drizzle } = requireDb('drizzle-orm/node-postgres');
const { sql } = requireDb('drizzle-orm');
function version(name) {
  let dir = dirname(requireDb.resolve(name));
  while (true) {
    try {
      const p = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      if (p.name === name) return p.version;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`Cannot locate package version: ${name}`);
    dir = parent;
  }
}
function fault(label) { return new Error(`specimen:${label}`); }
function causedBy(error, label) {
  for (let i = 0; error && i < 10; i++, error = error.cause) {
    if (error.message === `specimen:${label}`) return true;
  }
  return false;
}
async function scenario(name, { failBegin, failRollback, failCommit, rollbackTag, failCallback } = {}) {
  const commands = [];
  const releases = [];
  let callbackCount = 0;
  let listenersDuringCallback = null;
  // Even an unexpected native connection attempt is refused before a socket can exist.
  class ForbiddenClient { constructor() { throw fault('UNEXPECTED_REAL_CLIENT'); } }
  const pool = new Pool({ Client: ForbiddenClient, max: 1 });
  const client = new EventEmitter();
  client.query = async (q) => {
    const text = (typeof q === 'string' ? q : q.text).trim().toUpperCase();
    const command = text.split(/\s+/)[0];
    commands.push(command);
    if (command === 'BEGIN' && failBegin) throw fault('BEGIN');
    if (command === 'ROLLBACK' && failRollback) throw fault('ROLLBACK');
    if (command === 'COMMIT' && failCommit) throw fault('COMMIT');
    return { command: command === 'COMMIT' && rollbackTag ? 'ROLLBACK' : command,
      rows: [], rowCount: 0, fields: [], oid: 0 };
  };
  client.release = (error) => { releases.push(Boolean(error)); };
  pool.connect = async () => client;
  pool.query = () => { throw fault('UNEXPECTED_POOL_QUERY'); };
  let outcome;
  try {
    const value = await drizzle(pool, { logger: false }).transaction(async (tx) => {
      callbackCount++;
      listenersDuringCallback = client.listenerCount('error');
      await tx.execute(sql`select 1`);
      if (failCallback) throw fault('CALLBACK');
      return 'callback-value';
    });
    outcome = { resolved: true, value };
  } catch (error) {
    outcome = { resolved: false, markers: ['BEGIN', 'CALLBACK', 'ROLLBACK', 'COMMIT']
      .filter((label) => causedBy(error, label)), errorName: error?.name ?? typeof error };
  } finally {
    await pool.end(); // Actual pool was never permitted to create a client.
  }
  return { name, commands, callbackCount, releases, listenersDuringCallback, outcome };
}
(async () => {
  const versionReceipt = { pg: version('pg'), drizzle: version('drizzle-orm') };
  const sessionFile = join(dirname(requireDb.resolve('drizzle-orm/node-postgres')), 'session.cjs');
  console.log(JSON.stringify({ versions: versionReceipt,
    sessionSha256: createHash('sha256').update(readFileSync(sessionFile)).digest('hex') }));
  assert.deepEqual(versionReceipt, { pg: '8.23.0', drizzle: '0.45.2' }, 'pin drift; report before interpreting');
  const healthy = await scenario('success');
  assert.deepEqual(healthy.commands, ['BEGIN', 'SELECT', 'COMMIT']);
  assert.equal(healthy.callbackCount, 1);
  assert.equal(healthy.outcome.resolved, true);
  assert.equal(healthy.outcome.value, 'callback-value');
  assert.deepEqual(healthy.releases, [false]);
  console.log(JSON.stringify(healthy));
  for (const [name, options] of [
    ['begin-failure', { failBegin: true }],
    ['callback-failure', { failCallback: true }],
    ['rollback-failure', { failCallback: true, failRollback: true }],
    ['commit-transport-like-failure', { failCommit: true, failRollback: true }],
    ['commit-rollback-tag', { rollbackTag: true }],
  ]) console.log(JSON.stringify(await scenario(name, options)));
  console.log('DIAGNOSTIC COMPLETE: mock client only; negative-case observations are not a native database PASS.');
})().catch((error) => { console.error('SPECIMEN STOP:', error.message); process.exitCode = 1; });
