import { readFileSync } from 'node:fs';
import { running } from './support/state';

export default async function globalTeardown(): Promise<void> {
  const stack = running.stack;
  if (!stack) {
    return;
  }
  const refused = readFileSync(stack.egressLog, 'utf8');
  try {
    await stack.stop();
  } finally {
    running.services?.stop();
    delete running.stack;
  }
  if (refused !== '') {
    throw new Error(
      `non-loopback connection from a stack process:\n${refused}`,
    );
  }
}
