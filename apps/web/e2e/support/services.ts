// The disposable PostgreSQL, Redis, object storage and Temporal CLI of one end-to-end run, started and
// removed by the run itself. No relative imports: `services.integration.mjs` loads this file with
// Node's type stripping.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Server } from 'node:net';
import { join } from 'node:path';
import { onExit } from 'signal-exit';

export interface TestServices {
  /** Where the services are, by the variables `test-services.sh` names. */
  readonly env: Readonly<Record<string, string>>;
  readonly containers: readonly string[];
  stop(): void;
}

/**
 * One run at a time in a checkout: a second one would replace the services under the first. The lock is
 * a Linux abstract socket, which the system releases when the process ends in any way.
 */
async function lockCheckout(script: string, set: string): Promise<Server> {
  const checkout = createHash('sha256').update(script).digest('hex');
  const lock = createServer().unref();
  lock.listen(`\0storyhand-${set}-${checkout}`);
  try {
    await once(lock, 'listening');
  } catch (error) {
    throw new Error(
      'Another end-to-end run is open in this checkout. Close it, or run from another worktree.',
      { cause: error },
    );
  }
  return lock;
}

async function finished(child: ChildProcess): Promise<string> {
  let output = '';
  let errors = '';
  child.stdout?.on('data', (chunk) => (output += String(chunk)));
  child.stderr?.on('data', (chunk) => (errors += String(chunk)));
  await once(child, 'close');
  if (child.exitCode !== 0) {
    throw new Error(
      `The test services did not start. Is Docker running?\n${errors.slice(-2000)}`,
    );
  }
  return output;
}

/**
 * Starts the services and removes them when `stop` is called or this process ends first: by Ctrl-C,
 * a closed terminal or an error. Only a forced kill leaves them, and the next run replaces those.
 */
export async function startServices(
  repoRoot: string,
  set = 'e2e',
): Promise<TestServices> {
  const script = join(repoRoot, 'scripts/test-services.sh');
  const lock = await lockCheckout(script, set);
  // Its own process group, so that a run that ends early also ends what the script is doing.
  const starting = spawn(script, ['start', set], {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  const remove = (): void => {
    if (starting.pid && starting.exitCode === null) {
      process.kill(-starting.pid, 'SIGKILL');
    }
    spawnSync(script, ['stop', set], { stdio: 'ignore' });
    lock.close();
  };
  const forget = onExit(remove);
  const stop = (): void => {
    forget();
    remove();
  };
  try {
    const variables = [
      ...(await finished(starting)).matchAll(/^export (\w+)=(.*)$/gm),
    ];
    const { TEST_CONTAINERS: containers = '', ...env }: Record<string, string> =
      Object.fromEntries(
        variables.map(([, name = '', value = '']) => [name, value]),
      );
    return { env, containers: containers.split(','), stop };
  } catch (error) {
    stop();
    throw error;
  }
}
