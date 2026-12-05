// AGF-06 T02: D1 negative. A Workflow that imports a Node-only module; `bundleWorkflowCode` must FAIL for it.
import { readFileSync } from 'node:fs';

export async function nodeImportWorkflow(): Promise<number> {
  return readFileSync('/dev/null').length;
}
