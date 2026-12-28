// Which test jobs a run of CI needs: see README.md. The standard output is the job's outputs.
import process from 'node:process';
import { createScopeService } from './scope.module.ts';

const { reached, all, fallback, lines } = createScopeService().decide(
  process.argv.includes('--all'),
);
if (fallback !== undefined) {
  console.error('The base cannot be compared, so every suite runs.', fallback);
}
console.error(
  `${String(reached.length)} of ${String(all)} suites: ${reached.join(', ')}`,
);
for (const line of lines) {
  console.log(line);
}
