// The disposable PostgreSQL, Redis, object storage and Temporal CLI of one end-to-end run, started and
// removed by the run itself. No relative imports: `services.integration.mjs` loads this file with
// Node's type stripping.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onExit } from 'signal-exit';

export interface TestServices {
  /** Where the services are, by the variables `test-services.sh` names. */
  readonly env: Readonly<Record<string, string>>;
  readonly containers: readonly string[];
  stop(): void;
}

/** One run at a time in a checkout: a second one would replace the services under the first. */
function claimCheckout(script: string, set: string): string {
  const checkout = createHash('sha256').update(script).digest('hex');
  const claim = join(tmpdir(), `storyhand-${set}-${checkout.slice(0, 8)}.pid`);
  const owner = readOwner(claim);
  if (owner !== undefined) {
    throw new Error(
      `Another end-to-end run (process ${String(owner)}) is open in this checkout. Close it, or run from another worktree.`,
    );
  }
  writeFileSync(claim, String(process.pid));
  return claim;
}

/** The live process that holds the claim; a killed run leaves a claim that counts no more. */
function readOwner(claim: string): number | undefined {
  try {
    const owner = Number(readFileSync(claim, 'utf8'));
    process.kill(owner, 0);
    return owner;
  } catch {
    return undefined;
  }
}

function runScript(script: string, set: string): Promise<string> {
  return new Promise((done, fail) => {
    const child = spawn(script, ['start', set], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let errors = '';
    child.stdout.on('data', (chunk) => (output += String(chunk)));
    child.stderr.on('data', (chunk) => (errors += String(chunk)));
    child.on('error', fail);
    child.on('close', (code) => {
      if (code === 0) {
        done(output);
      } else {
        fail(
          new Error(
            `The test services did not start. Is Docker running?\n${errors.slice(-2000)}`,
          ),
        );
      }
    });
  });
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
  const claim = claimCheckout(script, set);
  const remove = (): void => {
    spawnSync(script, ['stop', set], { stdio: 'ignore' });
    rmSync(claim, { force: true });
  };
  const forget = onExit(remove);
  const variables = [
    ...(await runScript(script, set)).matchAll(/^export (\w+)=(.*)$/gm),
  ];
  const { TEST_CONTAINERS: containers = '', ...env }: Record<string, string> =
    Object.fromEntries(
      variables.map(([, name = '', value = '']) => [name, value]),
    );
  return {
    env,
    containers: containers.split(','),
    stop: () => {
      forget();
      remove();
    },
  };
}
