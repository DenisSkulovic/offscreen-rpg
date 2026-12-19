import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INFRA_SECTION_BY_ID } from '../suites/infra/manifest.mjs';

export const REPO_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

/** @typedef {'infra' | 'package' | 'app'} SubjectKind */
/** @typedef {'registered' | 'placeholder' | 'not-implemented'} ImplementationStatus */

export const INFRA_SUITE = Object.freeze({
  kind: 'infra',
  id: 'infra',
  defaultProfile: 'diagnostic',
  implementationStatus: 'registered',
  adapter: 'suites/infra',
  profiles: Object.freeze({
    source: Object.freeze({
      sections: Object.freeze(['source-suite']),
    }),
    diagnostic: Object.freeze({
      sections: Object.freeze(['diagnostic-suite']),
    }),
  }),
});

/**
 * @param {string} repoRoot
 * @param {'packages' | 'apps'} category
 */
export function discoverWorkspacePackages(repoRoot, category) {
  const base = join(repoRoot, category);
  let entries;
  try {
    entries = readdirSync(base, { withFileTypes: true });
  } catch {
    return [];
  }

  /** @type {Array<{ dirName: string, manifestName: string }>} */
  const discovered = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const pkgPath = join(base, entry.name, 'package.json');
    try {
      const parsed = JSON.parse(readFileSync(pkgPath, 'utf8'));
      if (typeof parsed.name !== 'string' || parsed.name.length === 0) continue;
      discovered.push({ dirName: entry.name, manifestName: parsed.name });
    } catch {
      continue;
    }
  }

  return discovered.sort((left, right) =>
    left.manifestName.localeCompare(right.manifestName),
  );
}

/**
 * @param {string} repoRoot
 */
export function buildVerificationCatalog(repoRoot) {
  const packages = discoverWorkspacePackages(repoRoot, 'packages');
  const apps = discoverWorkspacePackages(repoRoot, 'apps');

  /** @type {Array<Record<string, unknown>>} */
  const packageEntries = packages.map((entry) => ({
    kind: 'package',
    dirName: entry.dirName,
    manifestName: entry.manifestName,
    implementationStatus: 'not-implemented',
  }));

  /** @type {Array<Record<string, unknown>>} */
  const appEntries = apps.map((entry) => ({
    kind: 'app',
    dirName: entry.dirName,
    manifestName: entry.manifestName,
    implementationStatus: 'not-implemented',
  }));

  return Object.freeze({
    infra: INFRA_SUITE,
    packages: Object.freeze(packageEntries),
    apps: Object.freeze(appEntries),
    unimplemented: Object.freeze({
      packages: packageEntries
        .filter((row) => row.implementationStatus === 'not-implemented')
        .map((row) => row.manifestName),
      apps: appEntries.map((row) => row.manifestName),
    }),
  });
}

/**
 * @param {ReturnType<typeof discoverWorkspacePackages>} discovered
 * @param {string} name
 */
export function resolveWorkspaceName(discovered, name) {
  const byDir = discovered.filter((entry) => entry.dirName === name);
  const byManifest = discovered.filter((entry) => entry.manifestName === name);
  const matches = new Map(
    [...byDir, ...byManifest].map((entry) => [entry.manifestName, entry]),
  );

  if (matches.size === 0) {
    return { ok: false, message: `unknown subject name: ${name}` };
  }
  if (matches.size > 1) {
    return { ok: false, message: `ambiguous subject name: ${name}` };
  }

  const [entry] = matches.values();
  return { ok: true, entry };
}

/**
 * @param {SubjectKind} kind
 * @param {string} [name]
 * @param {string} repoRoot
 */
export function resolveSubject(kind, name, repoRoot) {
  if (kind === 'infra') {
    if (name) {
      return { ok: false, message: 'infra subject does not accept a name' };
    }
    return { ok: true, subject: INFRA_SUITE };
  }

  if (kind !== 'package' && kind !== 'app') {
    return { ok: false, message: `unknown subject kind: ${kind}` };
  }
  if (!name) {
    return { ok: false, message: `${kind} requires a name` };
  }

  const discovered = discoverWorkspacePackages(
    repoRoot,
    kind === 'package' ? 'packages' : 'apps',
  );
  const resolved = resolveWorkspaceName(discovered, name);
  if (!resolved.ok) {
    return resolved;
  }

  return {
    ok: true,
    subject: {
      kind,
      dirName: resolved.entry.dirName,
      manifestName: resolved.entry.manifestName,
      implementationStatus: 'not-implemented',
    },
  };
}

/** Planned sections from section ids and their definitions. */
function plannedSections(ids, definitionOf, defaultTier, live) {
  return ids.map((id) => {
    const definition = definitionOf(id);
    const requiresLive = definition?.tier === 'LIVE';
    return {
      id,
      tier: definition?.tier ?? defaultTier(id),
      plannedStatus: requiresLive && !live ? 'NOT-RUN' : 'PLANNED',
      scenarioIds: definition?.scenarioIds ?? [],
      timeoutMs: definition?.timeoutMs ?? null,
    };
  });
}

const isIncomplete = (sections, live) =>
  !live && sections.some((row) => row.plannedStatus === 'NOT-RUN');

function buildInfraPlan(subject, profileId, input) {
  const profile = subject.profiles[profileId];
  if (!profile) {
    return { ok: false, message: `unknown profile: ${profileId}` };
  }
  const sectionIds = [...profile.sections];
  if (input.section && !sectionIds.includes(input.section)) {
    return {
      ok: false,
      message: `section ${input.section} is not in profile ${profileId}`,
    };
  }
  const sections = plannedSections(
    input.section ? [input.section] : sectionIds,
    (id) => INFRA_SECTION_BY_ID.get(id),
    (id) => (id === 'source-suite' ? 'SOURCE' : 'FIXTURE'),
    input.live,
  );
  return {
    ok: true,
    plan: {
      subject: { kind: 'infra', id: 'infra' },
      profile: profileId,
      live: Boolean(input.live),
      mode: input.live ? 'live' : 'source',
      incomplete: isIncomplete(sections, input.live),
      sections,
      adapter: subject.adapter,
    },
  };
}

function sectionSelectionError(input, profileId, profileSections, known) {
  if (!input.section) return null;
  if (!known.some((row) => row.id === input.section)) {
    return `unknown section: ${input.section}`;
  }
  if (!profileSections.includes(input.section)) {
    return `section ${input.section} is not in profile ${profileId}`;
  }
  return null;
}

function buildPackagePlan(subject, profileId, input) {
  const profiles = subject.profiles;
  if (!Object.prototype.hasOwnProperty.call(profiles, profileId)) {
    return { ok: false, message: `unknown profile: ${profileId}` };
  }
  const sectionDefinitions = subject.sections ?? [];
  const profileSections = [...profiles[profileId]];
  const message = sectionSelectionError(
    input,
    profileId,
    profileSections,
    sectionDefinitions,
  );
  if (message) return { ok: false, message };

  const definitionById = new Map(
    sectionDefinitions.map((row) => [row.id, row]),
  );
  const sections = plannedSections(
    input.section ? [input.section] : profileSections,
    (id) => definitionById.get(id),
    () => 'SOURCE',
    input.live,
  );
  return {
    ok: true,
    plan: {
      subject: { kind: 'package', manifestName: subject.manifestName },
      profile: profileId,
      live: Boolean(input.live),
      mode: input.live ? 'live' : 'source',
      sections,
      manifestPath: subject.manifestPath,
      adapter: subject.adapter ?? null,
      incomplete: isIncomplete(sections, input.live),
    },
  };
}

/**
 * @param {{ subject: object, profile?: string, section?: string, live?: boolean }} input
 */
export function buildVerificationPlan(input) {
  const { subject } = input;
  const profileId =
    input.profile ??
    ('defaultProfile' in subject ? subject.defaultProfile : undefined);

  if (!profileId) {
    return { ok: false, message: 'missing profile' };
  }
  if (subject.kind === 'infra') {
    return buildInfraPlan(subject, profileId, input);
  }
  if (subject.implementationStatus === 'not-implemented') {
    return {
      ok: false,
      exitCode: 1,
      message: `suite not implemented: ${subject.manifestName}`,
    };
  }
  if (
    subject.implementationStatus === 'registered' ||
    subject.implementationStatus === 'placeholder'
  ) {
    return buildPackagePlan(subject, profileId, input);
  }
  return { ok: false, message: 'unsupported subject' };
}
