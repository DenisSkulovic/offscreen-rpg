/**
 * Build-time Workflow bundle. Compiles the app Workflow closure with the real
 * AiSdkPlugin, verifies the resolved package composition (one shared plugin
 * instance, one shared peer set) and writes dist/workflow-bundle.js plus
 * dist/bundle-receipt.json atomically. Never imported by the Worker runtime.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleWorkflowCode, DefaultLogger, type BundleOptions } from '@temporalio/worker';
import { createSyntheticPlugin } from './models/synthetic.js';

export const RECEIPT_FORMAT = 1;
export const PLUGIN_NAME = '@temporalio/vercel-ai-sdk';
export const CORE_NAME = '@offscreen/agent-core';
export const DEVELOPER_NAME = '@offscreen/storyteller-developer';
export const DEVELOPER_PROFILE_SPECIFIER = `${DEVELOPER_NAME}/profile`;
/** Node-only modules of the developer package; never admitted to a Workflow bundle. */
export const DEVELOPER_NODE_ONLY: readonly string[] = Object.freeze(['client', 'client-primitives', 'http-mission']);

/** Exact app pins (package.json). */
export const APP_PINS: Readonly<Record<string, string>> = Object.freeze({
  '@ai-sdk/mcp': '2.0.66',
  '@ai-sdk/provider': '4.0.39',
  '@temporalio/activity': '1.24.0',
  '@temporalio/vercel-ai-sdk': '2.0.0',
  '@temporalio/worker': '1.24.0',
  '@temporalio/workflow': '1.24.0',
  ai: '7.0.183',
  long: '5.3.2',
  protobufjs: '8.7.1',
  zod: '4.6.7',
});

/** Packages the plugin resolves itself (overridden to the Temporal pin). */
export const PLUGIN_DEPENDENCY_PINS: Readonly<Record<string, string>> = Object.freeze({
  '@temporalio/client': '1.24.0',
  '@temporalio/common': '1.24.0',
  '@temporalio/plugin': '1.24.0',
  '@temporalio/workflow-streams': '1.24.0',
});

/** Packages that must be one instance in every consumer and in the bundle. */
export const SHARED_NAMES: readonly string[] = Object.freeze([
  '@ai-sdk/mcp',
  '@ai-sdk/provider',
  '@temporalio/vercel-ai-sdk',
  '@temporalio/workflow',
  'ai',
  'long',
  'protobufjs',
  'zod',
]);

export interface PackageIdentity {
  readonly root: string;
  readonly version: string;
}
export type IdentityMap = Readonly<Record<string, PackageIdentity>>;

export interface Composition {
  /** Resolved from the compiled app anchor. */
  readonly app: IdentityMap;
  /** Resolved from the compiled Core dist/loop/generate.js anchor. */
  readonly core: IdentityMap;
  /** Resolved from the plugin's real package root. */
  readonly plugin: IdentityMap;
  readonly coreRoot: string;
  readonly workspaceRoot: string;
  /** Real path of the resolved pure `@offscreen/storyteller-developer/profile` entry. */
  readonly profileEntry: string;
}

export interface BundleResource {
  readonly path: string;
}

function readJson(file: string): { name?: string; version?: string } {
  return JSON.parse(readFileSync(file, 'utf8')) as { name?: string; version?: string };
}

/** Nearest ancestor package root whose package.json carries the given name. */
function rootFromEntry(entry: string, name: string): string | null {
  let dir = path.dirname(entry);
  for (;;) {
    const manifest = path.join(dir, 'package.json');
    if (existsSync(manifest) && readJson(manifest).name === name) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Node lookup of <name>/package.json from an anchor file, ignoring `exports`. */
export function locatePackage(anchorFile: string, name: string): PackageIdentity {
  const req = createRequire(anchorFile);
  const dirs = req.resolve.paths(name) ?? [];
  for (const dir of dirs) {
    const manifest = path.join(dir, name, 'package.json');
    if (existsSync(manifest)) {
      const root = realpathSync(path.dirname(manifest));
      const version = readJson(path.join(root, 'package.json')).version;
      if (typeof version !== 'string') throw new Error(`no-version:${name}`);
      return { root, version };
    }
  }
  throw new Error(`unresolved:${name}`);
}

function identityMap(anchor: string, names: readonly string[]): IdentityMap {
  const out: Record<string, PackageIdentity> = {};
  for (const name of names) out[name] = locatePackage(anchor, name);
  return out;
}

export function findWorkspaceRoot(from: string): string {
  let dir = from;
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('workspace-root-not-found');
    dir = parent;
  }
}

/** Resolve installed identity from the app, Core and plugin anchors. */
export function resolveComposition(appAnchorFile: string): Composition {
  const appAnchor = realpathSync(appAnchorFile);
  const workspaceRoot = realpathSync(findWorkspaceRoot(path.dirname(appAnchor)));
  const appNames = [...Object.keys(APP_PINS), CORE_NAME];
  const app = identityMap(appAnchor, appNames);
  const coreIdentity = app[CORE_NAME];
  if (coreIdentity === undefined) throw new Error('unresolved:core');
  const coreRoot = coreIdentity.root;
  const coreAnchor = path.join(coreRoot, 'dist', 'loop', 'generate.js');
  if (!existsSync(coreAnchor)) throw new Error('core-not-built');
  const core = identityMap(coreAnchor, SHARED_NAMES);
  const pluginIdentity = app[PLUGIN_NAME];
  if (pluginIdentity === undefined) throw new Error('unresolved:plugin');
  // The package root must also be what the real /workflow export resolves to.
  const exportEntry = createRequire(appAnchor).resolve(`${PLUGIN_NAME}/workflow`);
  const exportRoot = rootFromEntry(realpathSync(exportEntry), PLUGIN_NAME);
  if (exportRoot !== pluginIdentity.root) throw new Error('plugin-export-root-mismatch');
  const pluginAnchor = path.join(pluginIdentity.root, 'lib', 'plugin.js');
  // Only names the plugin declares: an undeclared name would resolve through the
  // pnpm hoisted store and say nothing about the plugin's own resolution.
  const manifest = JSON.parse(readFileSync(path.join(pluginIdentity.root, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  };
  const declared = new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
  ]);
  const pluginNames = [
    ...SHARED_NAMES.filter((name) => name !== PLUGIN_NAME),
    '@temporalio/activity',
    '@temporalio/worker',
    ...Object.keys(PLUGIN_DEPENDENCY_PINS),
  ].filter((name) => declared.has(name));
  const plugin = identityMap(pluginAnchor, pluginNames);
  const profileEntry = realpathSync(createRequire(appAnchor).resolve(DEVELOPER_PROFILE_SPECIFIER));
  return { app, core, plugin, coreRoot, workspaceRoot, profileEntry };
}

/** Throws on a wrong pin or on any distinct resolved instance. Pure. */
export function assertComposition(composition: Composition): void {
  const pins = { ...APP_PINS, ...PLUGIN_DEPENDENCY_PINS };
  for (const [scope, map] of [
    ['app', composition.app],
    ['core', composition.core],
    ['plugin', composition.plugin],
  ] as const) {
    for (const [name, identity] of Object.entries(map)) {
      const expected = pins[name];
      if (expected !== undefined && identity.version !== expected) {
        throw new Error(`pin-mismatch:${scope}:${name}`);
      }
    }
  }
  const appPlugin = composition.app[PLUGIN_NAME];
  if (appPlugin === undefined || composition.core[PLUGIN_NAME]?.root !== appPlugin.root) {
    throw new Error('plugin-instance-mismatch');
  }
  for (const name of [...SHARED_NAMES, '@temporalio/activity', '@temporalio/worker']) {
    const roots = new Set<string>();
    for (const map of [composition.app, composition.core, composition.plugin]) {
      const identity = map[name];
      if (identity !== undefined) roots.add(identity.root);
    }
    if (roots.size !== 1) throw new Error(`instance-mismatch:${name}`);
  }
  for (const name of Object.keys(PLUGIN_DEPENDENCY_PINS)) {
    if (composition.plugin[name] === undefined) throw new Error(`unresolved:${name}`);
  }
}

type Importer = Readonly<Record<string, { specifier: string; version: string }>>;

/** Minimal reader for one `importers:` block of pnpm-lock.yaml (v9). */
export function parseImporter(lock: string, importer: string): Importer {
  const lines = lock.split('\n');
  const start = lines.indexOf(`  ${importer}:`);
  if (start < 0) throw new Error(`importer-missing:${importer}`);
  const out: Record<string, { specifier: string; version: string }> = {};
  let name: string | null = null;
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (/^ {2}\S/.test(line) || /^\S/.test(line)) break;
    const entry = /^ {6}(?:'([^']+)'|([^\s':][^\s:]*)):$/.exec(line);
    if (entry !== null) {
      name = entry[1] ?? entry[2] ?? null;
      continue;
    }
    const field = /^ {8}(specifier|version): (.*)$/.exec(line);
    if (field !== null && name !== null) {
      const current = out[name] ?? { specifier: '', version: '' };
      const value = (field[2] ?? '').replace(/^'|'$/g, '');
      out[name] = field[1] === 'specifier' ? { ...current, specifier: value } : { ...current, version: value };
    }
  }
  return out;
}

/** The app importer must resolve the same full snapshots as Agent Core's. */
export function assertLockfileComposition(lock: string): string {
  const app = parseImporter(lock, 'apps/agent-worker');
  const core = parseImporter(lock, 'packages/ai/agent-core');
  const key = app[PLUGIN_NAME]?.version;
  if (key === undefined || key !== core[PLUGIN_NAME]?.version) {
    throw new Error('lockfile-plugin-snapshot-mismatch');
  }
  for (const name of Object.keys(app)) {
    const a = app[name];
    const c = core[name];
    if (a !== undefined && c !== undefined && !a.version.startsWith('link:') && a.version !== c.version) {
      throw new Error(`lockfile-resolution-mismatch:${name}`);
    }
  }
  for (const name of SHARED_NAMES) {
    const v = app[name]?.version;
    const pin = APP_PINS[name];
    if (v === undefined || pin === undefined || !(v === pin || v.startsWith(`${pin}(`))) {
      throw new Error(`lockfile-pin-mismatch:${name}`);
    }
  }
  return key;
}

function packageOfResource(resource: string): { name: string; root: string } | null {
  let dir = path.dirname(resource);
  for (;;) {
    const manifest = path.join(dir, 'package.json');
    if (existsSync(manifest)) {
      const name = readJson(manifest).name;
      if (typeof name === 'string') return { name, root: dir };
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Verify captured webpack module resources against the admitted roots. */
export function assertBundleResources(
  composition: Composition,
  resources: readonly BundleResource[],
  describe: (resource: string) => { name: string; root: string } | null = packageOfResource,
): void {
  const admitted = new Map<string, string>();
  for (const name of SHARED_NAMES) {
    const identity = composition.app[name];
    if (identity !== undefined) admitted.set(name, identity.root);
  }
  admitted.set(CORE_NAME, composition.coreRoot);
  const seen = new Map<string, Set<string>>();
  for (const { path: resource } of resources) {
    if (/[\\/]test[\\/]|[\\/]fixtures?[\\/]/.test(resource.slice(composition.workspaceRoot.length))) {
      throw new Error('forbidden-resource');
    }
    const owner = describe(resource);
    if (owner === null) continue;
    const roots = seen.get(owner.name) ?? new Set<string>();
    roots.add(owner.root);
    seen.set(owner.name, roots);
  }
  for (const [name, root] of admitted) {
    const roots = seen.get(name);
    if (roots === undefined) {
      if (name === PLUGIN_NAME || name === CORE_NAME || name === 'ai') {
        throw new Error(`bundle-missing:${name}`);
      }
      continue;
    }
    if (roots.size !== 1 || !roots.has(root)) throw new Error(`bundle-instance-mismatch:${name}`);
  }
  const pluginRoot = admitted.get(PLUGIN_NAME);
  if (
    pluginRoot === undefined ||
    !resources.some((r) => r.path === path.join(pluginRoot, 'lib', 'preload-polyfills.js'))
  ) {
    throw new Error('plugin-bundler-hook-not-applied');
  }
  const developerRoot = rootFromEntry(composition.profileEntry, DEVELOPER_NAME);
  if (developerRoot === null) throw new Error('bundle-missing:developer-root');
  for (const { path: resource } of resources) {
    const relative = path.relative(developerRoot, resource).split(path.sep).join('/');
    if (/^(?:dist|src)\/(?:client|client-primitives|http-mission)\.(?:js|ts|d\.ts)$/.test(relative)) {
      throw new Error('bundle-forbidden:developer-node-only');
    }
  }
  if (!resources.some((r) => r.path === composition.profileEntry)) throw new Error('bundle-missing:developer-profile');
  const generate = path.join(composition.coreRoot, 'dist', 'loop', 'generate.js');
  if (!resources.some((r) => r.path === generate)) throw new Error('bundle-missing:core-generate');
  if (!resources.some((r) => r.path === path.join(pluginRoot, 'lib', 'workflow.js'))) {
    throw new Error('bundle-missing:plugin-workflow');
  }
}

interface ModuleLike {
  resource?: unknown;
  modules?: Iterable<ModuleLike>;
}

function collectResources(modules: Iterable<ModuleLike>, out: Set<string>): void {
  for (const module of modules) {
    if (typeof module.resource === 'string') {
      const clean = module.resource.split(/[?#]/)[0] ?? module.resource;
      try {
        out.add(realpathSync(clean));
      } catch {
        out.add(clean);
      }
    }
    if (module.modules !== undefined) collectResources(module.modules, out);
  }
}

type PluginHookConfig = Parameters<NonNullable<BundleOptions['webpackConfigHook']>>[0];

export interface CompiledBundle {
  readonly code: string;
  readonly resources: readonly BundleResource[];
}

/** Compile with the real plugin; capture resources via a composed webpack hook. */
export async function compileBundle(options: {
  readonly workflowsPath: string;
  readonly plugins: BundleOptions['plugins'];
}): Promise<CompiledBundle> {
  const captured = new Set<string>();
  const webpackConfigHook = (config: PluginHookConfig): PluginHookConfig => {
    const capture = {
      apply(compiler: { hooks: { done: { tap(name: string, fn: (stats: never) => void): void } } }) {
        compiler.hooks.done.tap('offscreen-agent-worker-capture', (stats: never) => {
          const compilation = (stats as { compilation: { modules: Iterable<ModuleLike> } }).compilation;
          collectResources(compilation.modules, captured);
        });
      },
    };
    return { ...config, plugins: [...(config.plugins ?? []), capture as never] };
  };
  const bundle = await bundleWorkflowCode({
    workflowsPath: options.workflowsPath,
    ...(options.plugins === undefined ? {} : { plugins: options.plugins }),
    webpackConfigHook,
    logger: new DefaultLogger('WARN'),
  });
  return { code: bundle.code, resources: [...captured].map((p) => ({ path: p })) };
}

export function sha256Hex(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export interface BundleReceiptV1 {
  readonly format: 1;
  readonly bundleSha256: string;
  readonly bundleBytes: number;
  readonly workflowsPath: string;
  readonly pins: Readonly<Record<string, string>>;
  readonly resolved: Readonly<Record<string, string>>;
  readonly pluginSnapshot: string;
}

export function buildReceipt(
  composition: Composition,
  pluginSnapshot: string,
  code: string,
  workflowsPath: string,
): BundleReceiptV1 {
  const pins: Record<string, string> = {};
  const resolved: Record<string, string> = {};
  const relative = (root: string): string => path.relative(composition.workspaceRoot, root).split(path.sep).join('/');
  for (const [name, identity] of Object.entries({ ...composition.plugin, ...composition.app })) {
    pins[name] = identity.version;
    resolved[name] = relative(identity.root);
  }
  const sorted = <T>(record: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
  return {
    format: RECEIPT_FORMAT,
    bundleSha256: sha256Hex(code),
    bundleBytes: Buffer.byteLength(code),
    workflowsPath,
    pins: sorted(pins),
    resolved: sorted(resolved),
    pluginSnapshot,
  };
}

async function atomicWrite(file: string, content: string): Promise<void> {
  const temp = `${file}.${process.pid}.tmp`;
  try {
    await writeFile(temp, content, { flag: 'wx' });
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

/** Full build: verify, compile, verify, write. */
export async function buildBundle(distDir: string): Promise<BundleReceiptV1> {
  const here = path.join(distDir, 'build-bundle.js');
  const composition = resolveComposition(here);
  assertComposition(composition);
  const lockPath = path.join(composition.workspaceRoot, 'pnpm-lock.yaml');
  const pluginSnapshot = assertLockfileComposition(readFileSync(lockPath, 'utf8'));
  const workflowsPath = path.join(distDir, 'workloads', 'storyteller', 'workflow.js');
  const compiled = await compileBundle({
    workflowsPath,
    plugins: [createSyntheticPlugin()],
  });
  assertBundleResources(composition, compiled.resources);
  const receipt = buildReceipt(composition, pluginSnapshot, compiled.code, 'workloads/storyteller/workflow.js');
  await mkdir(distDir, { recursive: true });
  await atomicWrite(path.join(distDir, 'workflow-bundle.js'), compiled.code);
  await atomicWrite(path.join(distDir, 'bundle-receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`);
  return receipt;
}

const entry = process.argv[1];
if (entry !== undefined && realpathSync(entry) === fileURLToPath(import.meta.url)) {
  buildBundle(path.dirname(fileURLToPath(import.meta.url))).then(
    (receipt) => {
      process.stdout.write(`bundle ${receipt.bundleSha256} ${receipt.bundleBytes}\n`);
    },
    (error: unknown) => {
      process.stderr.write(`build-bundle failed: ${error instanceof Error ? error.message : 'unknown'}\n`);
      process.exitCode = 1;
    },
  );
}
