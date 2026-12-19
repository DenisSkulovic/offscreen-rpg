#!/usr/bin/env node
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CONTEXT_NAME } from './stack-pins.mjs';
import {
  parseKubeConfigDocument,
  stringifyKubeConfig,
} from './kubeconfig-yaml.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_OUT = resolve(
  homedir(),
  '.kube/offscreen-release-headlamp.config',
);

/**
 * @param {string} kubeconfigText
 * @param {string} contextName
 * @returns {string}
 */
export function selectContext(kubeconfigText, contextName) {
  const doc = parseKubeConfigDocument(kubeconfigText);
  const contexts =
    /** @type {{ name: string, context: { cluster: string, user: string } }[]} */ (
      doc.contexts ?? []
    );
  const match = contexts.find((entry) => entry.name === contextName);
  if (!match) {
    throw new Error(`Context not found: ${contextName}`);
  }
  const clusterName = match.context.cluster;
  const userName = match.context.user;
  const clusters =
    /** @type {{ name: string, cluster: Record<string, unknown> }[]} */ (
      doc.clusters ?? []
    );
  const users =
    /** @type {{ name: string, user: Record<string, unknown> }[]} */ (
      doc.users ?? []
    );
  const cluster = clusters.find((entry) => entry.name === clusterName);
  const user = users.find((entry) => entry.name === userName);
  if (!cluster || !user) {
    throw new Error(
      `Context ${contextName} is missing cluster or user entries`,
    );
  }
  const minified = {
    apiVersion: doc.apiVersion ?? 'v1',
    kind: doc.kind ?? 'Config',
    clusters: [cluster],
    contexts: [match],
    users: [user],
    'current-context': contextName,
  };
  return stringifyKubeConfig(minified);
}

/**
 * @param {string} outPath
 * @param {string} repoRoot
 */
export function assertOutputPath(outPath, repoRoot) {
  const trimmed = typeof outPath === 'string' ? outPath.trim() : '';
  if (!trimmed) {
    throw new Error('Output path must not be empty');
  }
  const resolvedOut = resolve(trimmed);
  const resolvedRoot = resolve(repoRoot);
  const rootWithSep = resolvedRoot.endsWith(sep)
    ? resolvedRoot
    : `${resolvedRoot}${sep}`;
  if (resolvedOut === resolvedRoot || resolvedOut.startsWith(rootWithSep)) {
    throw new Error('Refusing to write kubeconfig inside the repository');
  }
}

/**
 * @param {string} outPath
 * @param {string} content
 * @param {string} repoRoot
 */
export function writeKubeconfigFile(outPath, content, repoRoot) {
  assertOutputPath(outPath, repoRoot);
  const resolved = resolve(outPath);
  const dir = dirname(resolved);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(resolved, content, { encoding: 'utf8', mode: 0o600 });
}

/**
 * @param {string} contextName
 * @returns {string}
 */
export function readKubeconfigFromEnvironment(contextName) {
  const result = spawnSync(
    'kubectl',
    ['config', 'view', '--context', contextName, '--minify', '--flatten'],
    { encoding: 'utf8', env: process.env },
  );
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim();
    throw new Error(detail || `kubectl config view failed for ${contextName}`);
  }
  return result.stdout;
}

/**
 * @param {string[]} argv
 * @returns {{ contextName: string, outPath: string } | { error: string }}
 */
function parseCliArgs(argv) {
  let contextName = CONTEXT_NAME;
  let outPath = DEFAULT_OUT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--context') {
      contextName = argv[i + 1] ?? '';
      i += 1;
    } else if (argv[i] === '--out') {
      outPath = argv[i + 1] ?? '';
      i += 1;
    } else {
      return { error: `Unknown argument: ${argv[i]}` };
    }
  }
  if (contextName !== CONTEXT_NAME) {
    return {
      error: `Only context ${CONTEXT_NAME} is allowed for Headlamp export`,
    };
  }
  return { contextName, outPath };
}

/**
 * @param {string[]} argv
 */
export function runCli(argv = process.argv.slice(2)) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(
      `Usage: node scripts/repo-tools/headlamp-kubeconfig.mjs [--context ${CONTEXT_NAME}] [--out PATH]`,
    );
    return 0;
  }
  const args = parseCliArgs(argv);
  if ('error' in args) {
    console.error(args.error);
    return 1;
  }
  const { contextName, outPath } = args;
  try {
    assertOutputPath(outPath, REPO_ROOT);
    const kubeconfigText = readKubeconfigFromEnvironment(contextName);
    const minified = selectContext(kubeconfigText, contextName);
    writeKubeconfigFile(outPath, minified, REPO_ROOT);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  console.log(`Wrote Headlamp kubeconfig to ${resolve(outPath)}`);
  return 0;
}

const thisFile = fileURLToPath(import.meta.url);
const invoked =
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === pathToFileURL(thisFile).href;

if (invoked) {
  process.exitCode = runCli();
}
