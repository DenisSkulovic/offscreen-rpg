// Writes a kubeconfig that holds only the release cluster's context, for the Headlamp desktop app.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import process from 'node:process';
import { parse, stringify } from 'yaml';
import { z } from 'zod';

/** The only context whose credentials are exported: the Kind release cluster's. */
export const CONTEXT_NAME = 'kind-offscreen-release';
const REPO_ROOT = resolve(import.meta.dirname, '../..');
const DEFAULT_OUT = join(homedir(), '.kube/offscreen-release-headlamp.config');

const kubeconfigSchema = z.object({
  apiVersion: z.string().default('v1'),
  kind: z.string().default('Config'),
  clusters: z
    .array(z.looseObject({ cluster: z.unknown(), name: z.string() }))
    .nullish(),
  contexts: z
    .array(
      z.looseObject({
        context: z.looseObject({ cluster: z.string(), user: z.string() }),
        name: z.string(),
      }),
    )
    .nullish(),
  users: z
    .array(z.looseObject({ name: z.string(), user: z.unknown() }))
    .nullish(),
});

/** The kubeconfig with only the named context, its cluster and its user. */
export function selectContext(
  kubeconfigText: string,
  contextName: string,
): string {
  const config = kubeconfigSchema.parse(parse(kubeconfigText));
  const match = config.contexts?.find(({ name }) => name === contextName);
  if (!match) {
    throw new Error(`Context not found: ${contextName}`);
  }
  const cluster = config.clusters?.find(
    ({ name }) => name === match.context.cluster,
  );
  const user = config.users?.find(({ name }) => name === match.context.user);
  if (!cluster || !user) {
    throw new Error(
      `Context ${contextName} is missing cluster or user entries`,
    );
  }
  return stringify(
    {
      apiVersion: config.apiVersion,
      kind: config.kind,
      clusters: [cluster],
      contexts: [match],
      users: [user],
      'current-context': contextName,
    },
    { lineWidth: 0 },
  );
}

function assertOutputPath(outPath: string, repoRoot: string): void {
  if (outPath.trim() === '') {
    throw new Error('Output path must not be empty');
  }
  if (`${resolve(outPath.trim())}${sep}`.startsWith(resolve(repoRoot) + sep)) {
    throw new Error('Refusing to write kubeconfig inside the repository');
  }
}

export function writeKubeconfigFile(
  outPath: string,
  content: string,
  repoRoot: string,
): void {
  assertOutputPath(outPath, repoRoot);
  const resolved = resolve(outPath);
  mkdirSync(dirname(resolved), { recursive: true });
  writeFileSync(resolved, content, { encoding: 'utf8', mode: 0o600 });
}

function readKubeconfigFromEnvironment(contextName: string): string {
  const { status, stdout, stderr } = spawnSync(
    'kubectl',
    ['config', 'view', '--context', contextName, '--minify', '--flatten'],
    { encoding: 'utf8' },
  );
  if (status !== 0) {
    // Without kubectl there is no output at all.
    const detail = [stderr, stdout].find(Boolean)?.trim();
    throw new Error(detail ?? `kubectl config view failed for ${contextName}`);
  }
  return stdout;
}

interface CliArguments {
  contextName: string;
  outPath: string;
}

function parseCliArguments(
  argv: readonly string[],
): CliArguments | { error: string } {
  let contextName = CONTEXT_NAME;
  let outPath = DEFAULT_OUT;
  for (let i = 0; i < argv.length; i += 2) {
    const value = argv[i + 1] ?? '';
    if (argv[i] === '--context') {
      contextName = value;
    } else if (argv[i] === '--out') {
      outPath = value;
    } else {
      return { error: `Unknown argument: ${String(argv[i])}` };
    }
  }
  if (contextName !== CONTEXT_NAME) {
    return {
      error: `Only context ${CONTEXT_NAME} is allowed for Headlamp export`,
    };
  }
  return { contextName, outPath };
}

/** Runs the command and returns its exit status. */
export function runCli(argv: readonly string[]): number {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(
      `Usage: node scripts/repo-tools/headlamp-kubeconfig.ts [--context ${CONTEXT_NAME}] [--out PATH]`,
    );
    return 0;
  }
  const args = parseCliArguments(argv);
  if ('error' in args) {
    console.error(args.error);
    return 1;
  }
  const { contextName, outPath } = args;
  try {
    assertOutputPath(outPath, REPO_ROOT);
    const kubeconfig = readKubeconfigFromEnvironment(contextName);
    writeKubeconfigFile(
      outPath,
      selectContext(kubeconfig, contextName),
      REPO_ROOT,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  console.log(`Wrote Headlamp kubeconfig to ${resolve(outPath)}`);
  return 0;
}

if (import.meta.main) {
  process.exitCode = runCli(process.argv.slice(2));
}
