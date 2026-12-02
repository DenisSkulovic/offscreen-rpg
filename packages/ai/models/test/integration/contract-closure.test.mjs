import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// Private test-only relative paths into built owner output (not package exports).
import * as inferenceRecipe from '../../dist/requests/recipe-contract.js';
import * as coreTyped from '../../../agents/dist/missions/typed-contracts.js';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const custodyAuthority = require('../../../../commerce/usage/dist/src/authority/authority.js');
const custodySchema = require('../../../../commerce/usage/dist/src/schema/index.js');
const custodyRequire = createRequire(
  resolve(here, '../../../../commerce/usage/package.json'),
);
const { getTableConfig } = custodyRequire('drizzle-orm/pg-core');

const coreDist = resolve(here, '../../../agents/dist');
const repoRoot = resolve(here, '../../../../..');

// Independent canonicalization: sorted-key JSON, no owner helper is used.
function stable(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stable(value[k])}`)
    .join(',')}}`;
}
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

test('complete recipe registry bytes match across inference and agent-core and custody digest', () => {
  const a = inferenceRecipe.E1_RECIPE_REGISTRY;
  const b = coreTyped.E1_RECIPE_REGISTRY;
  assert.ok(a && b, 'both registries exported');
  assert.ok(
    JSON.stringify(a).includes('instructions'),
    'registry includes instructions',
  );
  const bytesA = Buffer.from(stable(a), 'utf8');
  const bytesB = Buffer.from(stable(b), 'utf8');
  assert.ok(bytesA.equals(bytesB), 'canonical registry bytes byte-identical');
  // E1_SOURCE_DIGEST is a literal in authority.ts; independently derived here as
  // sha256 over sorted-key canonical JSON of the complete registry.
  assert.match(custodyAuthority.E1_SOURCE_DIGEST, /^[0-9a-f]{64}$/);
  assert.equal(sha256(bytesA.toString('utf8')), custodyAuthority.E1_SOURCE_DIGEST);
  assert.equal(sha256(bytesB.toString('utf8')), custodyAuthority.E1_SOURCE_DIGEST);
});

test('registry mutation changes the digest (discriminating negative)', () => {
  const mutated = structuredClone(inferenceRecipe.E1_RECIPE_REGISTRY);
  mutated.recipes[0].instructions += ' ';
  assert.notEqual(sha256(stable(mutated)), custodyAuthority.E1_SOURCE_DIGEST);
});

test('sibling-relied exports exist with expected types', async () => {
  const plugin = await import('../../dist/plugin.js');
  const guarded = await import('../../dist/execution/guarded-model.js');
  const index = await import('../../dist/index.js');
  const wire = await import('../../dist/requests/wire.js');
  const route = await import('../../dist/routing/route.js');
  assert.equal(typeof plugin.createFixtureGuardedPlugin, 'function');
  assert.equal(typeof plugin.createGuardedPlugin, 'function');
  assert.equal(typeof guarded.createGuardedProvider, 'function');
  assert.equal(typeof index.createGuardedPlugin, 'function');
  assert.equal(typeof index.inferenceRoute, 'object');
  assert.equal(typeof index.inferenceRouteHash, 'string');
  assert.equal(typeof route.inferenceRoute, 'object');
  assert.equal(typeof wire.prepareWire, 'function');
  assert.equal(wire.E1_PINNED_SOURCE_DIGEST, custodyAuthority.E1_SOURCE_DIGEST);
  assert.equal(typeof coreTyped.admitTypedMission, 'function');
  assert.equal(typeof coreTyped.typedMissionWorkflowId, 'function');
  assert.equal(typeof coreTyped.utf8ByteLength, 'function');
  assert.equal(typeof inferenceRecipe.isToolCallId, 'function');
  assert.equal(typeof inferenceRecipe.validateReadArguments, 'function');
  assert.equal(typeof custodyAuthority.E1_SOURCE_DIGEST, 'string');
  assert.ok(Object.isFrozen(inferenceRecipe.E1_RECIPE_REGISTRY));
  assert.ok(Object.isFrozen(coreTyped.E1_RECIPE_REGISTRY));
});

function reachableDistFiles(entry) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
      const next = resolve(dirname(file), m[1]);
      if (existsSync(next) && next.endsWith('.js')) queue.push(next);
    }
  }
  return seen;
}

test('Workflow-side agent-core entry does not import the Node inference package', () => {
  const files = reachableDistFiles(resolve(coreDist, 'workflow.js'));
  assert.ok(files.size > 1, 'traversal reached workflow dependencies');
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(
      text,
      /['"]@offscreen\/(models|inference|usage)(\/[^'"]*)?['"]/,
      `${file} must not import Node models/inference/custody packages`,
    );
    assert.doesNotMatch(
      text,
      /models\/dist|packages\/ai\/models|inference\/dist|packages\/ai\/inference/,
    );
  }
  const pkg = JSON.parse(
    readFileSync(resolve(coreDist, '../package.json'), 'utf8'),
  );
  const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
  assert.equal(deps['@offscreen/inference'], undefined);
  assert.equal(deps['@offscreen/models'], undefined);
});

test('original MissionV1 synthetic contracts are unchanged by typed contracts', async () => {
  const contractsJs = await import('../../../agents/dist/missions/contracts.js');
  assert.deepEqual(Object.keys(contractsJs), [], 'runtime contracts module stays type-only');
  const validate = await import('../../../agents/dist/missions/validate.js');
  assert.equal(typeof validate.admitMission, 'function');
  const dts = readFileSync(resolve(coreDist, 'missions/contracts.d.ts'), 'utf8');
  for (const name of ['AgentDefinitionV1', 'MissionV1', 'MissionOutcomeV1']) {
    assert.match(dts, new RegExp(`export (interface|type) ${name}\\b`));
  }
  assert.doesNotMatch(dts, /Typed|E1_RECIPE/);
  const typedJs = readFileSync(resolve(coreDist, 'missions/typed-contracts.js'), 'utf8');
  assert.doesNotMatch(typedJs, /contracts\.js|validate\.js/);
  const index = await import('../../../agents/dist/index.js');
  assert.equal(typeof index.missionWorkflowId, 'function');
  assert.equal(index.missionWorkflowId('m1'), index.missionWorkflowId('m1'));
  assert.notEqual(index.missionWorkflowId('m1'), index.typedMissionWorkflowId('m1'));
});

function migrationTables(sql) {
  const tables = new Map();
  for (const m of sql.matchAll(/CREATE TABLE "(\w+)" \(\n([\s\S]*?)\n\);/g)) {
    const cols = new Set();
    for (const line of m[2].split('\n')) {
      const c = /^\t"(\w+)"\s/.exec(line);
      if (c) cols.add(c[1]);
    }
    tables.set(m[1], cols);
  }
  return tables;
}

test('nine custody table declarations equal inference_foundation_e1 migration tables and columns', () => {
  const sql = readFileSync(
    resolve(repoRoot, 'packages/foundation/db/migrations/0027_inference_foundation_e1.sql'),
    'utf8',
  );
  const fromSql = migrationTables(sql);
  const declared = new Map();
  for (const value of Object.values(custodySchema)) {
    if (value && typeof value === 'object') {
      let cfg;
      try {
        cfg = getTableConfig(value);
      } catch {
        continue;
      }
      if (cfg && cfg.name) declared.set(cfg.name, new Set(cfg.columns.map((c) => c.name)));
    }
  }
  assert.equal(declared.size, 9, 'nine custody tables declared');
  assert.equal(fromSql.size, 9, 'nine migration tables');
  assert.deepEqual([...declared.keys()].sort(), [...fromSql.keys()].sort());
  for (const [name, cols] of declared) {
    assert.deepEqual([...cols].sort(), [...fromSql.get(name)].sort(), `columns of ${name}`);
  }
});
