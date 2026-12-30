// The built bundle command, run as the image's build runs it.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(
  new URL('../../dist/bundle-workflows.entry.js', import.meta.url),
);

/** Writes the role's Workflow bundle into `file`. */
export const writeWorkflowBundle = (file: string) => {
  execFileSync(process.execPath, [entry, file], { stdio: 'pipe' });
};
