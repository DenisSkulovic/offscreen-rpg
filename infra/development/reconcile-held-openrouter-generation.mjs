// `pnpm dev:play reconcile-held-openrouter-generation`: operator reconcile via authenticated supplier lookup.
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import {
  assertLivePlayProvisioning,
  readPlayProviderKey,
} from './config.mjs';
import { loadUsageAdmin } from './live-operator.mjs';

const root = process.cwd();

function fail(message) {
  console.error(`dev reconcile-held-openrouter-generation: ${message}`);
  process.exitCode = 1;
}

function parseArgs(argv) {
  let generationId;
  let confirm = false;
  let commandId;
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--confirm') confirm = true;
    else if (token === '--generation-id') {
      generationId = argv[++i];
      if (!generationId) throw new Error('--generation-id requires a value');
    } else if (token === '--command-id') {
      commandId = argv[++i];
      if (!commandId) throw new Error('--command-id requires a value');
    } else throw new Error(`unknown argument: ${token}`);
  }
  if (!generationId) {
    throw new Error(
      'usage: reconcile-held-openrouter-generation --generation-id <id> [--confirm] [--command-id <uuid>]',
    );
  }
  return { generationId, confirm, commandId };
}

async function loadModelsExecution(rootDir) {
  return import(
    pathToFileURL(
      join(rootDir, 'packages/ai/models/dist/execution/index.js'),
    ).href
  );
}

async function loadReconcileModule(rootDir) {
  return import(
    pathToFileURL(
      join(
        rootDir,
        'packages/commerce/usage/dist/src/reconcile-held-generation.js',
      ),
    ).href
  );
}

const OPERATOR_ID =
  process.env.USAGE_OPERATOR_ID ?? 'local-development-operator';

async function main() {
  const { generationId, confirm, commandId } = parseArgs(process.argv.slice(2));
  const guards = assertLivePlayProvisioning(root);
  const apiKey = readPlayProviderKey(root);
  const usage = await loadUsageAdmin(root);
  const { lookupOpenRouterGeneration } = await loadModelsExecution(root);
  const {
    executePreparedReconcile,
    loadReconcileTargetByProviderEffect,
    prepareReconcileHeldGeneration,
    STORY_DISPOSITION_AFTER_RECONCILE,
  } = await loadReconcileModule(root);

  try {
    const target = await loadReconcileTargetByProviderEffect(
      usage.database.db,
      generationId,
    );
    if (target === undefined) {
      throw new Error(
        `no unique usage attempt found for provider effect ${generationId}`,
      );
    }
    if (target.providerEffectId !== generationId) {
      throw new Error('stored attempt provider effect does not match request');
    }

    const receipt = await lookupOpenRouterGeneration(
      { apiKey },
      {
        generationId: target.providerEffectId,
        modelId: target.modelId,
        providerId: target.providerId,
        deadlineAtMs: Date.now() + 10_000,
      },
    );
    if (receipt.kind !== 'ok') {
      throw new Error(`supplier metadata unresolved: ${receipt.reason}`);
    }
    if (receipt.generationId !== target.providerEffectId) {
      throw new Error('authenticated supplier id does not match the stored attempt');
    }

    const prepared = await prepareReconcileHeldGeneration(usage.database.db, {
      supplier: {
        generationId: receipt.generationId,
        amountLexeme: receipt.totalCostLexeme,
        inputTokens: receipt.tokens.prompt,
        outputTokens: receipt.tokens.completion,
      },
      target,
      operatorId: OPERATOR_ID,
      reason:
        'reconcile held live OpenRouter generation with qualified supplier metadata',
      ...(commandId === undefined ? {} : { commandId }),
    });

    console.log('OpenRouter held-generation reconciliation');
    console.log('');
    console.log(`Checkout database: ${guards.target.database} (${guards.target.role})`);
    console.log(`Generation id: ${target.providerEffectId}`);
    console.log(`Route: ${target.routeId}@${target.routeVersion}`);
    console.log(`Model: ${target.modelId}`);
    console.log(`Provider: ${target.providerId}`);
    console.log(`Supplier charge (USD lexeme): ${receipt.totalCostLexeme}`);
    console.log(`Usage attempt: ${target.attemptId}`);
    console.log(`Target account: ${target.accountId}`);
    console.log(`Beneficiary user: ${target.beneficiaryUserId}`);
    console.log(`Story id: ${target.storyId ?? '(none)'}`);
    console.log(`Attempt state (before): ${target.attemptState}`);
    console.log('');
    console.log(
      'Story disposition after financial reconciliation (no gameplay retry):',
    );
    console.log(`- ${STORY_DISPOSITION_AFTER_RECONCILE}`);
    console.log('');
    console.log(`Command digest: ${prepared.commandDigest}`);

    if (!confirm) {
      console.log('');
      console.log(
        'No mutation performed. Re-run with --confirm to execute after review.',
      );
      return;
    }

    const rl = createInterface({ input, output });
    const answer = (
      await rl.question('Type YES to post the protected reconcile_attempt: ')
    ).trim();
    rl.close();
    if (answer !== 'YES') {
      throw new Error('operator confirmation refused');
    }

    const result = await executePreparedReconcile(usage.database.db, prepared);
    console.log(JSON.stringify(result, null, 2));
    assert.ok(result.status === 'applied' || result.status === 'sameCommand');
  } finally {
    await usage.close();
  }
}

main().catch((error) => fail(error.message));