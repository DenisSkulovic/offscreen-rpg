#!/usr/bin/env node
// Prints the workspaces that an application needs at runtime, one folder a line.
import path from 'node:path';

import { workspaceClosure } from '../common/workspace-graph.ts';

const [appPath, ...extra] = process.argv.slice(2);
if (appPath === undefined || appPath === '' || extra.length > 0) {
  console.error('usage: production-workspace-closure.ts <app-path>');
  process.exit(2);
}
try {
  const root = path.resolve(import.meta.dirname, '../../..');
  console.log(workspaceClosure(root, appPath).join('\n'));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
