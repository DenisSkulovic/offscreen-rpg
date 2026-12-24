// The workspaces that an application needs at runtime, read from the manifests on disk. The image
// builder runs it before anything is installed for it, so it uses Node's own modules only.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// The parents of every workspace pattern in pnpm-workspace.yaml.
const WORKSPACE_ROOTS = ['apps', 'packages', 'tools', 'infra'];
const PACKAGE_FAMILIES = [
  'domain',
  'ai',
  'commerce',
  'platform',
  'foundation',
  'web',
];
const SCAN_PARENTS = [
  ...WORKSPACE_ROOTS,
  ...PACKAGE_FAMILIES.map((family) => `packages/${family}`),
];

interface Workspace {
  readonly name: string;
  /** Its folder, from the repository root. */
  readonly relative: string;
  /** The workspaces its manifest declares for runtime. */
  readonly dependencies: readonly string[];
}

function normalizeRelative(appPath: string): string {
  const normalized = appPath
    .replaceAll('\\', '/')
    .replace(/^\.\/+/, '')
    .replace(/\/+$/, '');
  if (
    normalized.length === 0 ||
    normalized.startsWith('/') ||
    normalized.split('/').includes('..')
  ) {
    throw new Error(`invalid workspace path ${appPath}`);
  }
  return normalized;
}

/** The fields of a JSON object; none for any other value. */
function fieldsOf(value: unknown): Map<string, unknown> {
  return new Map(
    typeof value === 'object' && value !== null ? Object.entries(value) : [],
  );
}

/** The workspace in `relative`, or nothing when its folder holds no named manifest. */
function readWorkspace(root: string, relative: string): Workspace | undefined {
  const file = path.join(root, relative, 'package.json');
  if (!existsSync(file)) {
    return undefined;
  }
  const manifest = fieldsOf(JSON.parse(readFileSync(file, 'utf8')));
  const name = manifest.get('name');
  if (typeof name !== 'string' || name === '') {
    return undefined;
  }
  const dependencies = ['dependencies', 'optionalDependencies'].flatMap(
    (field) =>
      [...fieldsOf(manifest.get(field))]
        .filter(
          ([, spec]) =>
            typeof spec === 'string' && spec.startsWith('workspace:'),
        )
        .map(([dependency]) => dependency),
  );
  return { name, relative, dependencies };
}

function loadWorkspaces(root: string): Map<string, Workspace> {
  for (const family of PACKAGE_FAMILIES) {
    if (existsSync(path.join(root, `packages/${family}/package.json`))) {
      throw new Error(
        `workspace manifest on family directory packages/${family}`,
      );
    }
  }
  const byName = new Map<string, Workspace>();
  const folders = SCAN_PARENTS.filter((parent) =>
    existsSync(path.join(root, parent)),
  ).flatMap((parent) =>
    readdirSync(path.join(root, parent)).map((entry) => `${parent}/${entry}`),
  );
  for (const folder of folders) {
    const workspace = readWorkspace(root, folder);
    if (!workspace) {
      continue;
    }
    const first = byName.get(workspace.name);
    if (first) {
      throw new Error(
        `duplicate workspace name ${workspace.name}: ${first.relative} and ${folder}`,
      );
    }
    byName.set(workspace.name, workspace);
  }
  return byName;
}

/** The folders of the application in `appPath` and of every workspace it needs at runtime, sorted. */
export function workspaceClosure(root: string, appPath: string): string[] {
  const relative = normalizeRelative(appPath);
  const byName = loadWorkspaces(root);
  const start = [...byName.values()].find(
    (workspace) => workspace.relative === relative,
  );
  if (!start) {
    throw new Error(`unknown workspace path ${relative}`);
  }
  // A set visits what is added to it while it is read.
  const included = new Set([start]);
  for (const current of included) {
    for (const name of current.dependencies) {
      const dependency = byName.get(name);
      if (!dependency) {
        throw new Error(
          `unknown workspace dependency ${name} required by ${current.name}`,
        );
      }
      included.add(dependency);
    }
  }
  return [...included]
    .map((workspace) => workspace.relative)
    .sort((left, right) => left.localeCompare(right));
}
