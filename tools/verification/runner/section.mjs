import { diagnosticExcerpt } from '@offscreen/infra-verification/diagnostic-engine';
import { sanitizeChildScenarioResult } from './report.mjs';

/**
 * @typedef {object} LiveResourceAdapter
 * @property {(requirement: object, runContext: object) => Promise<{publicFacts: object, privateHandle: unknown, release: () => Promise<void>}>} acquire
 */

/**
 * @param {object} requirement
 * @param {object} runContext
 * @param {Record<string, LiveResourceAdapter>} adapters
 */
export async function acquireLiveResource(requirement, runContext, adapters) {
  if (!runContext.live) {
    throw new Error('resource acquire refused without --live');
  }
  const adapter = adapters[requirement.kind];
  if (!adapter) {
    return null;
  }
  return adapter.acquire(requirement, runContext);
}

/**
 * @param {string} resource
 */
export function resourceRequirementFromSpec(resource) {
  const [kind, profile] = resource.split(':');
  return { kind, profile, access: 'owned' };
}

const scenarioRow = (section, scenarioId, status, code) =>
  sanitizeChildScenarioResult(
    { status, reason: code, reasonCode: code },
    { scenarioId, sectionId: section.id, tier: section.tier },
  );

/** A section result in which every scenario has the same status and reason. */
function uniformResult(section, status, code, cleanup) {
  return {
    engine: { status, reason: code },
    scenarios: section.scenarioIds.map((id) =>
      scenarioRow(section, id, status, code),
    ),
    cleanup,
  };
}

const hasOwnedResources = (section) => (section.resources?.length ?? 0) > 0;

/** Acquire every resource of the section; false when an adapter is missing. */
async function acquireAll(section, runContext, handles) {
  for (const resource of section.resources ?? []) {
    const lease = await acquireLiveResource(
      resourceRequirementFromSpec(resource),
      runContext,
      runContext.adapters,
    );
    if (!lease) return false;
    handles.push({ resource, lease });
  }
  return true;
}

async function runScenarios(section, runContext, handles, rows) {
  for (const scenarioId of section.scenarioIds) {
    if (runContext.interrupted) {
      rows.push(scenarioRow(section, scenarioId, 'NOT-RUN', 'interrupted'));
      continue;
    }
    const raw = await runContext.runScenario?.({
      section,
      scenarioId,
      runContext,
      handles,
    });
    rows.push(
      sanitizeChildScenarioResult(
        raw ?? {
          status: 'NOT-RUN',
          reason: 'scenario-not-implemented',
          reasonCode: 'scenario-not-implemented',
        },
        { scenarioId, sectionId: section.id, tier: section.tier },
      ),
    );
  }
}

async function releaseAll(handles, cleanup) {
  for (const owned of handles.reverse()) {
    let status = 'PASS';
    let reason = null;
    try {
      await owned.lease.release();
    } catch (error) {
      status = 'FAIL';
      reason = diagnosticExcerpt(
        error instanceof Error ? error.message : 'cleanup failed',
      );
    }
    cleanup.push({ resource: owned.resource, status, reason });
  }
}

function aggregateStatus(rows) {
  const statuses = rows.map((row) => row.engine.status);
  if (statuses.every((status) => status === 'PASS')) return 'PASS';
  for (const worst of ['FAIL', 'BLOCKED', 'NOT-RUN']) {
    if (statuses.includes(worst)) return worst;
  }
  return 'FAIL';
}

export async function executeSectionWithCleanup(section, runContext) {
  const handles = [];
  const rows = [];
  /** @type {Array<{ resource: string, status: string, reason: string | null }>} */
  const cleanup = [];
  const live = hasOwnedResources(section) && section.tier !== 'SOURCE';

  if (live && !runContext.live) {
    return uniformResult(section, 'NOT-RUN', 'live-not-authorized', cleanup);
  }

  try {
    if (live && !(await acquireAll(section, runContext, handles))) {
      return uniformResult(
        section,
        'NOT-RUN',
        'resource-adapter-missing',
        cleanup,
      );
    }
    await runScenarios(section, runContext, handles, rows);
  } catch (error) {
    for (const scenarioId of section.scenarioIds) {
      if (!rows.some((row) => row.scenarioId === scenarioId)) {
        rows.push(
          scenarioRow(section, scenarioId, 'FAIL', 'resource-acquire-failed'),
        );
      }
    }
    return {
      engine: {
        status: 'FAIL',
        reason: 'resource-acquire-failed',
        detail: diagnosticExcerpt(
          error instanceof Error ? error.message : 'acquire failed',
        ),
      },
      scenarios: rows,
      cleanup,
    };
  } finally {
    await releaseAll(handles, cleanup);
  }

  return {
    engine: { status: aggregateStatus(rows) },
    scenarios: rows,
    cleanup,
  };
}
