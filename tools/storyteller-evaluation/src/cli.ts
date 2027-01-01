#!/usr/bin/env node
import { join } from 'node:path';

import { createEvaluationServices } from './evaluation.module.js';

const [command, ...others] = process.argv.slice(2);
if (command === 'check' && others.length === 0) {
  // The command is started in the root of the repository.
  const { caseCatalog } = createEvaluationServices(
    join(process.cwd(), 'content'),
  );
  for (const { name, refusals } of await caseCatalog.checkCases()) {
    if (refusals.length === 0) {
      console.log(`${name}: whole`);
    }
    for (const refusal of refusals) {
      console.error(`${name}: ${refusal}`);
      process.exitCode = 1;
    }
  }
} else {
  console.error('Usage: pnpm evaluate check');
  process.exitCode = 1;
}
