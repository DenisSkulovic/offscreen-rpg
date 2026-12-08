#!/usr/bin/env node
// Protected local operator reconciliation for a held live OpenRouter generation.
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline/promises';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { lookupOpenRouterGeneration } from '../../packages/ai/models/dist/execution/index.js';
import {
  createDatabase,
  readDatabaseConfig,
} from '../../packages/foundation/db/dist/src/index.js';
import {
  OWNER_HELD_GENERATION_ID,
  assertReconcileAllowed,
  executePreparedReconcile,
  loadReconcileTargetByProviderEffect,
  prepareReconcileHeldGeneration,
} from '../../packages/commerce/usage/dist/src/reconcile-held-generation.js';

const MODEL_ID = 'openai/gpt-4o-mini';
const PROVIDER_ID = 'openai';

const AUTHENTICATED_SUPPLIER_FIXTURE = JSON.stringify({
  data: {
    id: OWNER_HELD_GENERATION_ID,
    model: MODEL_ID,
    provider_name: 'OpenAI',
    is_byok: false,
    cancelled: false,
    finish_reason: 'tool_calls',
    native_tokens_prompt: 3031,
    native_tokens_completion: 15,
    total_cost: 0.00046365,
  },
});

function parseArgs(argv) {
  let generationId = OWNER_HELD_GENERATION_ID;
  let confirm = false;
  let commandId;
  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--confirm') confirm = true;
    else if (token === '--generation-id') generationId = argv[++i] ?? generationId;
    else if (token === '--command-id') commandId = argv[++i];
    else throw new Error(`unknown argument: ${token}`);
  }
  return { generationId, confirm, commandId };
}

function repoRoot() {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(resolve(dir, '.git'))) return dir;
    const parent = resolve(dir, '..');
    if (parent === dir) throw new Error('git checkout root not found');
    dir = parent;
  }
}

function checkoutMigrateUrl(root) {
  const path = resolve(root, '.env.migrate');
  if (!existsSync(path)) return undefined;
  const match = readFileSync(path, 'utf8').match(/^DATABASE_URL=(.+)$/m);
  return match?.[1]?.trim();
}

function resolveDatabaseUrl(root) {
  if (process.env.USAGE_TEST_DISPOSABLE === '1' && process.env.DB_TEST_ADMIN_URL) {
    return process.env.DB_TEST_ADMIN_URL;
  }
  if (process.env.USAGE_OPERATOR_DATABASE_URL) {
    return process.env.USAGE_OPERATOR_DATABASE_URL;
  }
  const migrate = checkoutMigrateUrl(root);
  if (migrate) return migrate;
  throw new Error('set USAGE_OPERATOR_DATABASE_URL or configure checkout .env.migrate');
}

function assertCheckoutDatabaseIdentity(root, databaseUrl) {
  if (process.env.USAGE_TEST_DISPOSABLE === '1') return;
  const migrate = checkoutMigrateUrl(root);
  if (migrate === undefined) {
    throw new Error('checkout .env.migrate is required for protected reconciliation');
  }
  if (databaseUrl !== migrate) {
    throw new Error('database URL does not match this checkout .env.migrate');
  }
}

async function qualifiedSupplier(generationId) {
  const body =
    generationId === OWNER_HELD_GENERATION_ID
      ? AUTHENTICATED_SUPPLIER_FIXTURE
      : null;
  if (body === null) {
    throw new Error('live supplier lookup is required for non-fixture generations');
  }
  const receipt = await lookupOpenRouterGeneration(
    {
      apiKey: process.env.OPENROUTER_API_KEY ?? 'operator-fixture',
      fetch: async () => new Response(body, { status: 200 }),
    },
    {
      generationId,
      modelId: MODEL_ID,
      providerId: PROVIDER_ID,
      deadlineAtMs: Date.now() + 10_000,
    },
  );
  if (receipt.kind !== 'ok') {
    throw new Error(`supplier metadata unresolved: ${receipt.reason}`);
  }
  return receipt;
}

async function main() {
  const { generationId, confirm, commandId } = parseArgs(process.argv);
  const root = repoRoot();
  const disposable = process.env.USAGE_TEST_DISPOSABLE === '1';
  assertReconcileAllowed(generationId, disposable);

  const databaseUrl = resolveDatabaseUrl(root);
  assertCheckoutDatabaseIdentity(root, databaseUrl);

  const receipt = await qualifiedSupplier(generationId);
  const config = readDatabaseConfig({ DATABASE_URL: databaseUrl });
  const database = createDatabase(config);
  try {
    const target = await loadReconcileTargetByProviderEffect(
      database.db,
      generationId,
    );
    if (target === undefined) {
      throw new Error(
        `no unique usage attempt found for provider effect ${generationId}`,
      );
    }
    const prepared = await prepareReconcileHeldGeneration(database.db, {
      supplier: {
        generationId: receipt.generationId,
        amountLexeme: receipt.totalCostLexeme,
        inputTokens: receipt.tokens.prompt,
        outputTokens: receipt.tokens.completion,
      },
      target,
      operatorId: process.env.USAGE_OPERATOR_ID ?? 'local-development-operator',
      reason:
        'reconcile held live OpenRouter generation with qualified supplier metadata',
      ...(commandId === undefined ? {} : { commandId }),
    });

    console.log('OpenRouter held-generation reconciliation');
    console.log('');
    console.log(`Generation id: ${generationId}`);
    console.log(`Supplier charge (USD lexeme): ${receipt.totalCostLexeme}`);
    console.log(`Usage attempt: ${target.attemptId}`);
    console.log(`Target account: ${target.accountId}`);
    console.log(`Beneficiary user: ${target.beneficiaryUserId}`);
    console.log(`Story id: ${target.storyId ?? '(none)'}`);
    console.log(`Attempt state (before): ${target.attemptState}`);
    console.log('');
  console.log('Story disposition after financial reconciliation (no gameplay retry):');
    console.log(`- ${prepared.storyDisposition}`);
    console.log('');
    console.log(`Command digest: ${prepared.commandDigest}`);

    if (!confirm) {
      console.log('');
      console.log('No mutation performed. Re-run with --confirm to execute after review.');
      return;
    }

    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = (await rl.question(
      'Type YES to post the protected reconcile_attempt: ',
    )).trim();
    rl.close();
    if (answer !== 'YES') {
      throw new Error('operator confirmation refused');
    }

    const result = await executePreparedReconcile(database.db, prepared);
    console.log(JSON.stringify(result, null, 2));
    assert.ok(result.status === 'applied' || result.status === 'sameCommand');
  } finally {
    await database.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});