import { performance } from 'node:perf_hooks';
import process from 'node:process';
import {
  commandOutcome,
  executeChecks,
  runCommand,
} from '@offscreen/infra-verification/diagnostic-engine';
import { materializeExecutionPlan } from './plan.mjs';
import { executeSectionWithCleanup } from './section.mjs';
import {
  appendCleanupEntry,
  appendScenarioRow,
  createVerificationReport,
  finalizeReport,
  normalizeEngineStatus,
  sanitizeChildScenarioResult,
} from './report.mjs';

export const DEFAULT_COMMAND_TIMEOUT_MS = 15_000;
export const SHUTDOWN_GRACE_MS = 5_000;

function sectionEngineResult(sectionResult) {
  const normalized = normalizeEngineStatus(sectionResult.engine);
  return normalized.engine;
}

/** Run one section, record its rows and cleanup, and return its engine result. */
async function runSectionCheck(section, recorder) {
  const { report, persist, progress, deps, runContext } = recorder;
  const now = deps.now ?? (() => performance.now());
  const start = now();
  const sectionResult = await executeSectionWithCleanup(section, runContext);
  for (const scenario of sectionResult.scenarios) {
    appendScenarioRow(report, scenario, deps.repoRoot);
    persist();
    progress(
      `${scenario.status} ${section.id}/${scenario.scenarioId} (${scenario.durationMs}ms)\n`,
    );
  }
  for (const entry of sectionResult.cleanup) {
    appendCleanupEntry(report, entry);
    persist();
  }
  const durationMs = Math.max(0, Math.round(now() - start));
  const engine = sectionEngineResult(sectionResult);
  if (sectionResult.cleanup.some((row) => row.status === 'FAIL')) {
    return {
      ...engine,
      status: 'FAIL',
      reason: 'resource-cleanup-failed',
      durationMs,
    };
  }
  return { ...engine, durationMs };
}

/** A section blocked by an earlier failure gets a BLOCKED row per scenario. */
function recordBlockedSection(row, plan, recorder) {
  if (row.status !== 'BLOCKED') return;
  const { report, persist, progress, deps } = recorder;
  const section = plan.sections.find((entry) => entry.id === row.id);
  if (!section) return;
  for (const scenarioId of section.scenarioIds) {
    const scenario = sanitizeChildScenarioResult(
      {
        status: 'BLOCKED',
        reason: 'prerequisite-not-passed',
        reasonCode: 'prerequisite-not-passed',
      },
      { scenarioId, sectionId: section.id, tier: section.tier },
    );
    appendScenarioRow(report, scenario, deps.repoRoot);
    persist();
    progress(`BLOCKED ${section.id}/${scenarioId} (0ms)\n`);
  }
}

/**
 * @param {object} catalogPlan
 * @param {{
 *   repoRoot: string,
 *   adapters?: Record<string, import('./section.mjs').LiveResourceAdapter>,
 *   run?: typeof runCommand,
 *   runScenario?: Function,
 *   now?: () => number,
 *   progress?: (chunk: string) => void,
 *   revision?: string | null,
 *   dirty?: boolean | null,
 *   openReport?: typeof import('./report.mjs').openReportFile,
 * }} deps
 */
export async function runVerification(catalogPlan, deps) {
  const materialized = materializeExecutionPlan(catalogPlan);
  if (!materialized.ok) {
    return { ok: false, exitCode: 2, message: materialized.message };
  }

  const plan = materialized.plan;
  const runContext = {
    repoRoot: deps.repoRoot,
    live: plan.live,
    adapters: deps.adapters ?? {},
    run: deps.run ?? runCommand,
    runScenario: deps.runScenario,
    interrupted: false,
    runId: null,
  };

  const { report, path, persist } = createVerificationReport({
    repoRoot: deps.repoRoot,
    subject: plan.subject,
    profile: plan.profile,
    live: plan.live,
    revision: deps.revision ?? null,
    dirty: deps.dirty ?? null,
    selectedSections: plan.sections.map((row) => row.id),
    openReport: deps.openReport,
  });
  runContext.runId = report.runId;

  const progress = deps.progress ?? ((chunk) => process.stderr.write(chunk));
  progress(`Verification report: ${path}\n`);

  const recorder = { report, persist, progress, deps, runContext };
  const checks = plan.sections.map((section) => ({
    id: section.id,
    tier: section.tier,
    requires: section.requires,
    capability: null,
    command: null,
    run: () => runSectionCheck(section, recorder),
  }));

  await executeChecks(checks, {
    now: deps.now ?? (() => performance.now()),
    onResult: (row) => recordBlockedSection(row, plan, recorder),
  });

  finalizeReport(report, { interrupted: runContext.interrupted });
  persist();
  return { ok: true, exitCode: report.exitCode, report, reportPath: path };
}

/**
 * Bound child command helper for suite adapters.
 *
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd: string, timeoutMs?: number, run?: typeof runCommand }} options
 */
export async function runChildCommand(command, args, options) {
  const run = options.run ?? runCommand;
  const result = await run(command, args, {
    cwd: options.cwd,
    timeoutMs: options.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS,
  });
  const outcome = commandOutcome(result);
  if (result.reason === 'timeout') {
    return {
      status: 'TIMEOUT',
      reason: 'timeout',
      reasonCode: 'timeout',
      durationMs: options.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS,
      measurements: { exitCode: result.code },
    };
  }
  return {
    status: outcome.status,
    reason: outcome.reason ?? null,
    durationMs: 0,
    measurements: { exitCode: outcome.exitCode ?? result.code },
  };
}
