/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS is the point of this file. */
// CommonJS, like `@offscreen/db`: `pg` and Drizzle are loaded by `require` after telemetry.
const { drizzle } = require('drizzle-orm/node-postgres');
const { sql } = require('drizzle-orm');
const pg = require('pg');

function createDatabase(config) {
  const pool = new pg.Pool(config);
  pool.on('error', () => {});
  return { pool, db: drizzle(pool, { logger: false }) };
}

module.exports = { createDatabase, sql, pg };
