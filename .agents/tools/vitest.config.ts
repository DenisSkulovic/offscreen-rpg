// Runs the tests of the agent setup alone, for a repository that has no Vitest setup of its own.
import path from 'node:path';

export default {
  test: {
    root: path.resolve(import.meta.dirname, '../..'),
    include: ['.agents/test/*.check.ts'],
    testTimeout: 10_000,
  },
};
