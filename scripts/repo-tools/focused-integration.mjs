import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  fail,
  providerFreeEnvironment,
  root,
  run,
  runPnpm,
} from './process.mjs';
import { resetTestDatabase, testDatabaseUrl } from './reset-test-db.mjs';

const suites = {
  auth: 'auth.integration.js',
  stories: 'stories.integration.js',
  'stories-core': 'stories-core.integration.js',
  'stories-http': 'stories-http.integration.js',
  'stories-browser': 'stories-browser.integration.js',
  'story-start': 'story-start.integration.js',
  'story-resolution': 'story-resolution.integration.js',
  'story-updates': 'story-updates.integration.js',
  'private-route': 'private-route-evidence.integration.js',
  storyteller: 'storyteller.integration.js',
  'start-package': 'start-package.integration.js',
  'admin-session': 'admin-session.integration.js',
  'admin-policy': 'admin-policy.integration.js',
  'admin-player-reads': 'admin-player-reads.integration.js',
  'admin-diagnostics': 'admin-diagnostics.integration.js',
  'admin-usage': 'admin-usage.integration.js',
  'admin-audit': 'admin-audit.integration.js',
  'admin-cases': 'admin-cases.integration.js',
  'admin-situation': 'admin-situation.integration.js',
  'admin-control-ssr': 'admin-control-ssr.integration.js',
  'web-e1': 'web-e1-qualification.integration.js',
};

export const WEB_E1_OLD_COMMIT = '62d3aeef4a0d978ec69a99bde7f927c2669bd1a3';
export const WEB_E1_CONFIRMATION = 'offscreen_auth_test';
export const WEB_E1_PORTS = [3001, 3100, 3199];
const WEB_E1_OLD_HELPER = path.join(
  'tools',
  'api-integration',
  'dist',
  'test',
  'helpers',
  'api-only-auth.js',
);

/**
 * Pure: the explicit disposable confirmation and the fixed disposable database
 * target. Throws before any build or reset. Never echoes credentials.
 */
export function assertWebE1Disposable(environment, databaseUrl) {
  if (environment.OFFSCREEN_WEB_E1_CONFIRM_DISPOSABLE !== WEB_E1_CONFIRMATION) {
    throw new Error(
      `web-e1 requires OFFSCREEN_WEB_E1_CONFIRM_DISPOSABLE=${WEB_E1_CONFIRMATION}.`,
    );
  }
  const url = new URL(databaseUrl);
  if (
    url.hostname !== 'localhost' ||
    url.port !== '5432' ||
    url.pathname !== '/offscreen_auth_test'
  ) {
    throw new Error(
      'web-e1 refuses a database other than localhost:5432/offscreen_auth_test.',
    );
  }
}

/**
 * Pure given injected probes: the owner-supplied old checkout must be absolute,
 * not the current repository, the exact pinned clean checkout with installed
 * dependencies and the compiled legacy helper.
 */
export function assertWebE1OldRoot(oldRoot, currentRoot, probes) {
  if (typeof oldRoot !== 'string' || !path.isAbsolute(oldRoot)) {
    throw new Error('OFFSCREEN_WEB_E1_OLD_ROOT must be an absolute path.');
  }
  const resolved = path.resolve(oldRoot);
  if (resolved === path.resolve(currentRoot)) {
    throw new Error('web-e1 old checkout must not be the current repository.');
  }
  if (probes.toplevel(resolved) !== resolved) {
    throw new Error('web-e1 old checkout is not the root of its repository.');
  }
  if (probes.head(resolved) !== WEB_E1_OLD_COMMIT) {
    throw new Error(`web-e1 old checkout is not at ${WEB_E1_OLD_COMMIT}.`);
  }
  if (probes.status(resolved) !== '') {
    throw new Error('web-e1 old checkout is not clean.');
  }
  if (!probes.exists(path.join(resolved, 'node_modules'))) {
    throw new Error('web-e1 old checkout has no installed dependencies.');
  }
  if (!probes.exists(path.join(resolved, WEB_E1_OLD_HELPER))) {
    throw new Error('web-e1 old checkout has no compiled legacy auth helper.');
  }
  return resolved;
}

function gitProbe(cwd, args) {
  const result = spawnSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    shell: false,
  });
  if (result.error || result.status !== 0) {
    throw new Error('web-e1 old checkout git inspection failed.');
  }
  return result.stdout.trim();
}

export const nodeGitProbes = {
  toplevel: (cwd) =>
    path.resolve(gitProbe(cwd, ['rev-parse', '--show-toplevel'])),
  head: (cwd) => gitProbe(cwd, ['rev-parse', 'HEAD']),
  status: (cwd) => gitProbe(cwd, ['status', '--porcelain', '--ignored=no']),
  exists: existsSync,
};

/** Loopback port availability by a transient bind; resolves the busy ports. */
export function busyLoopbackPorts(ports) {
  return Promise.all(
    ports.map(
      (port) =>
        new Promise((resolve) => {
          const server = net.createServer();
          server.once('error', () => resolve(port));
          server.listen(port, '127.0.0.1', () =>
            server.close(() => resolve(undefined)),
          );
        }),
    ),
  ).then((results) => results.filter((port) => port !== undefined));
}

/** Everything the web-e1 suite requires before any build or database reset. */
export async function webE1Preflight(
  environment,
  databaseUrl,
  currentRoot,
  { probes = nodeGitProbes, busyPorts = busyLoopbackPorts } = {},
) {
  assertWebE1Disposable(environment, databaseUrl);
  const oldRoot = assertWebE1OldRoot(
    environment.OFFSCREEN_WEB_E1_OLD_ROOT,
    currentRoot,
    probes,
  );
  const busy = await busyPorts(WEB_E1_PORTS);
  if (busy.length > 0) {
    throw new Error(
      `web-e1 requires free loopback ports; busy: ${busy.join(', ')}.`,
    );
  }
  return { oldRoot };
}

function usage() {
  console.log('Usage: pnpm test:focus <suite> [test name pattern]');
  console.log(`Suites: ${Object.keys(suites).join(', ')}`);
  console.log(
    'This rebuilds the integration workspace and recreates only offscreen_auth_test.',
  );
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  try {
    const args = process.argv.slice(2);
    if (args[0] === '--') args.shift();
    const [suite, pattern, ...extra] = args;
    if (!suite || suite === '--help') {
      usage();
      process.exit(0);
    }
    if (!Object.hasOwn(suites, suite) || extra.length > 0) {
      usage();
      throw new Error(
        'Unknown suite or too many arguments. Quote a multi-word pattern.',
      );
    }
    let webE1Extra = {};
    if (suite === 'web-e1') {
      // Before any build or reset: confirmation, fixed DB, pinned old checkout, free ports.
      const { oldRoot } = await webE1Preflight(
        process.env,
        testDatabaseUrl,
        root,
      );
      webE1Extra = {
        OFFSCREEN_WEB_E1_CONFIRM_DISPOSABLE: WEB_E1_CONFIRMATION,
        OFFSCREEN_WEB_E1_OLD_ROOT: oldRoot,
      };
    }
    // Admin API suites are Nest-only; do not turbo-build api-integration (depends on web).
    if (
      suite === 'admin-session' ||
      suite === 'admin-policy' ||
      suite === 'admin-player-reads' ||
      suite === 'admin-diagnostics' ||
      suite === 'admin-usage' ||
      suite === 'admin-audit' ||
      suite === 'admin-cases' ||
      suite === 'admin-situation'
    ) {
      const env = providerFreeEnvironment();
      runPnpm(
        [
          'turbo',
          'run',
          'build',
          '--filter=@offscreen/api',
          '--filter=@offscreen/lab-support',
        ],
        { env },
      );
      runPnpm(['--filter', '@offscreen/api-integration', 'build'], { env });
    } else {
      runPnpm(
        ['turbo', 'run', 'build', '--filter=@offscreen/api-integration'],
        {
          env: providerFreeEnvironment(),
        },
      );
    }
    await resetTestDatabase({ build: false });
    const testArgs = ['--test', '--test-concurrency=1'];
    if (pattern) testArgs.push(`--test-name-pattern=${pattern}`);
    testArgs.push(
      path.join('tools', 'api-integration', 'dist', 'test', suites[suite]),
    );
    run(process.execPath, testArgs, {
      cwd: root,
      env: providerFreeEnvironment({
        ...webE1Extra,
        DATABASE_TEST_URL: testDatabaseUrl,
      }),
    });
  } catch (error) {
    fail(error);
  }
}
