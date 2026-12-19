import { INFRA_SECTION_BY_ID } from '../suites/infra/manifest.mjs';

const ALLOWED_TIERS = new Set([
  'SOURCE',
  'FIXTURE',
  'LIVE',
  'LIVE-OBSERVATION',
]);

/**
 * @typedef {{
 *   id: string,
 *   tier: string,
 *   requires?: string[],
 *   resources?: string[],
 *   scenarioIds: string[],
 *   timeoutMs: number | null,
 * }} ExecutableSection
 */

/**
 * @param {string} resource
 */
export function parseResourceSpec(resource) {
  const [kind, profile] = resource.split(':');
  if (!kind || !profile) {
    return { ok: false, message: `invalid resource spec: ${resource}` };
  }
  if (kind === 'postgres') {
    const allowedProfiles = new Set([
      'single',
      'constrained',
      'replicated',
      'dual-replicated',
    ]);
    if (!allowedProfiles.has(profile)) {
      return { ok: false, message: `unsupported resource profile: ${profile}` };
    }
    return { ok: true, kind, profile };
  }
  if (kind === 'redis') {
    const allowedProfiles = new Set(['single', 'constrained-noeviction']);
    if (!allowedProfiles.has(profile)) {
      return { ok: false, message: `unsupported resource profile: ${profile}` };
    }
    return { ok: true, kind, profile };
  }
  return { ok: false, message: `unsupported resource kind: ${kind}` };
}

const refuse = (message) => ({ ok: false, message });

function definitionError(planned, definition, subjectKind) {
  if (!definition && subjectKind === 'package') {
    return `unknown section id: ${planned.id}`;
  }
  if (definition && !ALLOWED_TIERS.has(definition.tier)) {
    return `invalid tier for section ${planned.id}`;
  }
  if (
    !definition &&
    subjectKind === 'infra' &&
    !INFRA_SECTION_BY_ID.has(planned.id)
  ) {
    return `unknown section id: ${planned.id}`;
  }
  return null;
}

function scenarioIdsError(planned, scenarioIds) {
  if (!scenarioIds.length) {
    return `section ${planned.id} has no scenario IDs`;
  }
  if (new Set(scenarioIds).size !== scenarioIds.length) {
    return `duplicate scenario IDs in section ${planned.id}`;
  }
  return null;
}

const scenarioIdsOf = (planned, definition) =>
  planned.scenarioIds !== undefined
    ? [...planned.scenarioIds]
    : [...(definition?.scenarioIds ?? [])];

const timeoutOf = (planned, definition) =>
  definition?.timeoutMs ?? planned.timeoutMs ?? null;

const tierOf = (planned, definition) =>
  planned.tier ?? definition?.tier ?? 'SOURCE';

const isInvalidTimeout = (timeoutMs) =>
  timeoutMs != null && (!Number.isFinite(timeoutMs) || timeoutMs <= 0);

/** The first refusal for a planned section, or null. */
function sectionRefusal(planned, definition, subjectKind) {
  const message = definitionError(planned, definition, subjectKind);
  if (message) return refuse(message);
  const idsMessage = scenarioIdsError(
    planned,
    scenarioIdsOf(planned, definition),
  );
  if (idsMessage) return refuse(idsMessage);
  for (const resource of definition?.resources ?? []) {
    const parsed = parseResourceSpec(resource);
    if (!parsed.ok) return parsed;
  }
  if (isInvalidTimeout(timeoutOf(planned, definition))) {
    return refuse(`invalid timeout for section ${planned.id}`);
  }
  return null;
}

/** One planned section as an executable section, or the first refusal. */
function materializeSection(planned, { definition, subjectKind, hasSource }) {
  const refusal = sectionRefusal(planned, definition, subjectKind);
  if (refusal) return refusal;
  return {
    ok: true,
    section: {
      id: planned.id,
      tier: tierOf(planned, definition),
      requires: hasSource && planned.id !== 'source' ? ['source'] : [],
      resources: definition?.resources ?? [],
      scenarioIds: scenarioIdsOf(planned, definition),
      timeoutMs: timeoutOf(planned, definition),
      plannedStatus: planned.plannedStatus ?? 'PLANNED',
    },
  };
}

function definitionsFor(subjectKind) {
  const definitionById = new Map();
  if (subjectKind === 'infra') {
    for (const row of INFRA_SECTION_BY_ID.values()) {
      definitionById.set(row.id, row);
    }
  }
  return definitionById;
}

/**
 * Validate stable section IDs, dependencies, resource specs and execution order.
 *
 * @param {object} catalogPlan from buildVerificationPlan
 */
export function materializeExecutionPlan(catalogPlan) {
  if (!catalogPlan?.sections?.length) {
    return refuse('empty plan');
  }

  const sectionIds = catalogPlan.sections.map((row) => row.id);
  if (new Set(sectionIds).size !== sectionIds.length) {
    return refuse('duplicate section IDs in plan');
  }

  const subjectKind = catalogPlan.subject?.kind;
  const definitionById = definitionsFor(subjectKind);
  const hasSource = sectionIds.includes('source');

  /** @type {ExecutableSection[]} */
  const sections = [];
  for (const planned of catalogPlan.sections) {
    const context = {
      definition: definitionById.get(planned.id),
      subjectKind,
      hasSource,
    };
    const materialized = materializeSection(planned, context);
    if (!materialized.ok) return materialized;
    sections.push(materialized.section);
  }

  if (!validateDependencyOrder(sections)) {
    return refuse('invalid section dependency ordering');
  }

  return {
    ok: true,
    plan: {
      subject: catalogPlan.subject,
      profile: catalogPlan.profile,
      live: Boolean(catalogPlan.live),
      mode: catalogPlan.mode,
      incomplete: Boolean(catalogPlan.incomplete),
      sections,
    },
  };
}

/**
 * @param {ExecutableSection[]} sections
 */
export function validateDependencyOrder(sections) {
  const seen = new Set();
  for (const section of sections) {
    for (const required of section.requires ?? []) {
      if (!seen.has(required)) return false;
    }
    seen.add(section.id);
  }
  return true;
}

/**
 * Peak sequential resource budget for selected sections (max single-section footprint).
 *
 * @param {ExecutableSection[]} sections
 */
export function peakResourceBudget(sections) {
  let peak = 0;
  for (const section of sections) {
    peak = Math.max(peak, section.resources?.length ?? 0);
  }
  return peak;
}
