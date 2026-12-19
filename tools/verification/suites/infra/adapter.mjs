import { join, relative } from 'node:path';
import { runCommand } from '@offscreen/infra-verification/diagnostic-engine';
import { INFRA_SECTION_BY_ID } from './manifest.mjs';
import {
  engineChildOutcome,
  mapInfraScenarioFromChild,
} from './child-mapping.mjs';

const ALLOWED_CHILD_SUITES = new Set(['source', 'diagnostic']);
const VERIFY_ENTRY = 'infra/verification/verify.mjs';

/**
 * @param {string} stderr
 */
export function extractChildReportPath(stderr) {
  if (typeof stderr !== 'string' || stderr.length === 0) return null;
  const diagnostic = /Diagnostic report:\s+(.+)/m.exec(stderr);
  if (diagnostic) return diagnostic[1].trim();
  const report = /Report:\s+(.+)/m.exec(stderr);
  if (report) return report[1].trim();
  return null;
}

/**
 * Parse explicit JSON child output only; never infer from unstructured text.
 *
 * @param {string} stdout
 */
export function parseInfraChildReport(stdout) {
  if (typeof stdout !== 'string' || stdout.trim().length === 0) {
    return { ok: false, reason: 'empty child stdout' };
  }
  try {
    const parsed = JSON.parse(stdout);
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, reason: 'child json was not an object' };
    }
    return { ok: true, report: parsed };
  } catch {
    return { ok: false, reason: 'child stdout was not valid json' };
  }
}

/**
 * @param {{
 *   repoRoot: string,
 *   childSuite: 'source' | 'diagnostic',
 *   run?: typeof runCommand,
 *   timeoutMs?: number,
 *   progress?: (chunk: string) => void,
 * }} options
 */
export async function invokeInfraVerifyChild(options) {
  if (!ALLOWED_CHILD_SUITES.has(options.childSuite)) {
    return {
      ok: false,
      reason: 'invalid-child-suite',
      outcome: {
        status: 'FAIL',
        reason: 'invalid-child-suite',
        reasonCode: 'invalid-child-suite',
      },
    };
  }

  const run = options.run ?? runCommand;
  const args = [VERIFY_ENTRY, '--suite', options.childSuite, '--json'];
  const started = Date.now();
  const result = await run(process.execPath, args, {
    cwd: options.repoRoot,
    timeoutMs: options.timeoutMs,
  });
  const durationMs = Math.max(0, Date.now() - started);
  const stderr = `${result.stderr ?? ''}`;
  options.progress?.(stderr);

  if (result.reason === 'timeout') {
    return {
      ok: false,
      durationMs,
      outcome: {
        status: 'TIMEOUT',
        reason: 'timeout',
        reasonCode: 'timeout',
      },
    };
  }

  const parsed = parseInfraChildReport(result.stdout ?? '');
  if (!parsed.ok) {
    return {
      ok: false,
      durationMs,
      outcome: {
        status: 'FAIL',
        reason: 'invalid-child-result',
        reasonCode: 'invalid-child-result',
      },
    };
  }

  const childReportPath = extractChildReportPath(stderr);
  return {
    ok: true,
    durationMs,
    childSuite: options.childSuite,
    childReport: parsed.report,
    childReportPath,
    exitCode: result.code,
  };
}

const failedChild = (code) => ({
  ok: false,
  outcome: { status: 'FAIL', reason: code, reasonCode: code },
});

function startSectionChild(sectionId, deps) {
  const definition = INFRA_SECTION_BY_ID.get(sectionId);
  if (!definition) return failedChild('unknown-section');
  if (!definition.childSuite) return failedChild('invalid-child-suite');
  return invokeInfraVerifyChild({
    repoRoot: deps.repoRoot,
    childSuite: definition.childSuite,
    timeoutMs: definition.timeoutMs,
    run: deps.run,
    progress: deps.progress,
  });
}

const repoRelativePath = (repoRoot, childReportPath) => {
  const absolute = childReportPath.startsWith(repoRoot)
    ? childReportPath
    : join(repoRoot, childReportPath);
  return relative(repoRoot, absolute).replace(/\\/g, '/');
};

/**
 * @param {object} plan
 * @param {{
 *   repoRoot: string,
 *   run?: typeof runCommand,
 *   progress?: (chunk: string) => void,
 * }} deps
 */
export function createInfraScenarioRunner(plan, deps) {
  /** @type {Map<string, Promise<object>>} */
  const inflight = new Map();

  /** One child invocation per section, shared by all its scenarios. */
  function loadSectionChild(sectionId) {
    if (!inflight.has(sectionId)) {
      inflight.set(
        sectionId,
        Promise.resolve(startSectionChild(sectionId, deps)),
      );
    }
    return inflight.get(sectionId);
  }

  return async function runInfraScenario({ section, scenarioId, runContext }) {
    const child = await loadSectionChild(section.id);
    const durationMs =
      typeof child.durationMs === 'number' ? child.durationMs : 0;

    if (!child.ok) {
      return { ...child.outcome, durationMs };
    }

    if (!child.childSuite || !child.childReport) {
      return { ...failedChild('invalid-child-result').outcome, durationMs };
    }

    const mapped = mapInfraScenarioFromChild(
      child.childSuite,
      child.childReport,
      scenarioId,
      Boolean(runContext.live),
    );
    const row = { ...engineChildOutcome(mapped), durationMs };
    if (child.childReportPath && scenarioId === section.scenarioIds[0]) {
      row.childReportPath = repoRelativePath(
        deps.repoRoot,
        child.childReportPath,
      );
    }
    return row;
  };
}

/**
 * @param {object} catalogPlan
 * @param {object} deps
 */
export function buildInfraVerificationDeps(catalogPlan, deps) {
  if (catalogPlan.subject?.kind !== 'infra') {
    return deps;
  }
  return {
    ...deps,
    runScenario: createInfraScenarioRunner(catalogPlan, deps),
  };
}
