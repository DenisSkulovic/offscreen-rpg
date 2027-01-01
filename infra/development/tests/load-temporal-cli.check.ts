// `pnpm dev:load` runs the durable tests with the Temporal CLI that the test services provide.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));

const cliNamedIn = (file: string) =>
  /storyhand-test\/temporal-\d+\.\d+\.\d+/.exec(
    readFileSync(join(REPO, file), 'utf8'),
  )?.[0];

test('DEV-71 the measurement names the Temporal CLI of the test services, not the newest one cached', () => {
  const provided = cliNamedIn('scripts/test-services.sh');
  expect(provided).toBeDefined();
  expect(cliNamedIn('infra/development/load/measure.sh')).toBe(provided);
});
