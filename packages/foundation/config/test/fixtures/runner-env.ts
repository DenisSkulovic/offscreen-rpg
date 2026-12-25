import process from 'node:process';

/** What Vitest sets for its own cases, and what CI and a terminal set for a run's looks. */
const NOT_INHERITED =
  /^(?:VITEST|TEST$|NODE_ENV$|MODE$|DEV$|PROD$|SSR$|BASE_URL$|CI$|FORCE_COLOR$)/u;

/** The environment for a runner that a case starts: as in a terminal, without colours. */
export const runnerEnv: NodeJS.ProcessEnv = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !NOT_INHERITED.test(name)),
  ),
  NO_COLOR: '1',
};
