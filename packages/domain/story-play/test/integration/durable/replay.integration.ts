// Specification: recorded executions of every Story Play Workflow replay against the Workflows as
// they are now (SP-337). The recordings are `test/fixtures/histories/`; the package's README says
// how they are made again.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { historyFromJSON } from '@temporalio/common/lib/proto-utils.js';
import { bundleWorkflowCode, Worker } from '@temporalio/worker';
import { expect, it } from 'vitest';
import * as workflows from '../../../src/worker/story-play.workflow.js';
import { attemptWorkflowsPath } from '../../../src/worker/index.js';

const HISTORIES = join(import.meta.dirname, '../../fixtures/histories');

async function recorded() {
  const names = await readdir(HISTORIES);
  return await Promise.all(
    names.sort().map(async (name) => ({
      workflowId: name,
      history: historyFromJSON(
        JSON.parse(await readFile(join(HISTORIES, name), 'utf8')),
      ),
    })),
  );
}

/** Temporal's own replay of each history, with what it refused. */
async function replayed(histories: Awaited<ReturnType<typeof recorded>>) {
  const workflowBundle = await bundleWorkflowCode({
    workflowsPath: attemptWorkflowsPath.replace(/\.js$/u, '.ts'),
  });
  const results: { history: string; refused: string | undefined }[] = [];
  for await (const { workflowId, error } of Worker.runReplayHistories(
    { workflowBundle },
    histories,
  )) {
    results.push({ history: workflowId, refused: error?.message });
  }
  return results;
}

it('SP-337 every recorded execution of each Workflow is carried on by the Workflows as they are', async () => {
  const histories = await recorded();

  const results = await replayed(histories);

  expect(results).toStrictEqual(
    histories.map(({ workflowId }) => ({
      history: workflowId,
      refused: undefined,
    })),
  );
  expect(
    new Set(
      histories.map(
        ({ history }) =>
          history.events?.[0]?.workflowExecutionStartedEventAttributes
            ?.workflowType?.name,
      ),
    ),
  ).toStrictEqual(new Set(Object.keys(workflows)));
}, 30_000);
