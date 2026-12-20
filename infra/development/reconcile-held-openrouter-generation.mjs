// `pnpm dev:play reconcile-held-openrouter-generation --generation-id <id> [--confirm]`: settles
// a held live attempt (sent, outcome unknown) with the cost from OpenRouter's authenticated
// generation record. Without --confirm it only shows what it would record. Migrator login only.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertLivePlayProvisioning, readPlayProviderKey } from './config.mjs';
import {
  confirmTyped,
  findHeldAttempt,
  openUsage,
  resolveHeldAttempt,
} from './usage-operator.mjs';

const root = process.cwd();
const OPERATOR_ID =
  process.env.USAGE_OPERATOR_ID ?? 'local-development-operator';
const USAGE_LINE =
  'usage: reconcile-held-openrouter-generation --generation-id <id> [--confirm]';

function parseArgs(argv) {
  let generationId;
  let confirm = false;
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--confirm') confirm = true;
    else if (token === '--generation-id') {
      generationId = argv[++i];
      if (!generationId) throw new Error('--generation-id requires a value');
    } else throw new Error(`unknown argument: ${token}`);
  }
  if (!generationId) throw new Error(USAGE_LINE);
  return { generationId, confirm };
}

async function main() {
  const { generationId, confirm } = parseArgs(process.argv.slice(2));
  const { target } = assertLivePlayProvisioning(root);
  const apiKey = readPlayProviderKey(root);
  const { lookupOpenRouterGeneration } = await import(
    pathToFileURL(join(root, 'packages/ai/models/dist/execution/index.js')).href
  );
  const { usage, db, close } = await openUsage(root);
  try {
    const { operation, attempt } = await findHeldAttempt(
      usage,
      db,
      generationId,
    );
    const receipt = await lookupOpenRouterGeneration(
      { apiKey },
      {
        generationId,
        modelId: attempt.item,
        providerId: attempt.host,
        deadlineAtMs: Date.now() + 10_000,
      },
    );
    if (receipt.kind !== 'ok') {
      throw new Error(`supplier record unresolved: ${receipt.reason}`);
    }

    console.log('Held OpenRouter generation');
    console.log(`Database: ${target.database} (${target.role})`);
    console.log(`Generation id: ${generationId}`);
    console.log(
      `Supplier, host and model: ${attempt.provider} ${attempt.host} ${attempt.item}`,
    );
    console.log(
      `Usage attempt: ${attempt.attemptId} (flags: ${attempt.flags.join(', ') || 'none'})`,
    );
    console.log(
      `Operation: ${operation.operationId}, account ${operation.accountId}`,
    );
    console.log(`Story: ${operation.storyId ?? '(none)'}`);
    console.log(`Supplier charge: ${receipt.totalCostLexeme} USD`);
    console.log(
      `Tokens: ${receipt.tokens.prompt} in, ${receipt.tokens.completion} out`,
    );
    console.log(
      'This settles the money only: the story is not retried, published or resumed.',
    );
    if (!confirm) {
      console.log('No change made. Re-run with --confirm to record it.');
      return;
    }
    if (!(await confirmTyped('Type YES to record the charge: ', 'YES'))) {
      throw new Error('operator did not confirm');
    }
    const result = await resolveHeldAttempt(usage, db, {
      attempt,
      receipt,
      operatorId: OPERATOR_ID,
    });
    console.log(
      `Attempt ${result.status}; open flags: ${result.flags.join(', ') || 'none'}.`,
    );
  } finally {
    await close();
  }
}

main().catch((error) => {
  console.error(`dev reconcile-held-openrouter-generation: ${error.message}`);
  process.exitCode = 1;
});
