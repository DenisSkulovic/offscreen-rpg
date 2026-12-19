#!/usr/bin/env node
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import {
  REPO_ROOT,
  buildVerificationCatalog,
  buildVerificationPlan,
  resolveSubject,
} from './catalog.mjs';
import { parseCliArgs } from './args.mjs';
import { runVerification } from './execute.mjs';
import { buildInfraVerificationDeps } from '../suites/infra/adapter.mjs';

/**
 * @param {object} plan
 * @param {object} deps
 */
export function buildVerificationExecutionDeps(plan, deps) {
  return buildInfraVerificationDeps(plan, deps);
}

/**
 * @param {object} catalog
 * @param {{ json?: boolean }} options
 */
export function formatCatalog(catalog, options = {}) {
  if (options.json) {
    return `${JSON.stringify(catalog, null, 2)}\n`;
  }

  const lines = [
    'verification catalog',
    `infra: ${catalog.infra.implementationStatus} (${catalog.infra.adapter})`,
    'packages:',
  ];
  for (const row of catalog.packages) {
    lines.push(`  ${row.manifestName}: ${row.implementationStatus}`);
  }
  lines.push('apps:');
  for (const row of catalog.apps) {
    lines.push(`  ${row.manifestName}: ${row.implementationStatus}`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * @param {object} plan
 * @param {{ json?: boolean }} options
 */
export function formatPlan(plan, options = {}) {
  if (options.json) {
    return `${JSON.stringify(plan, null, 2)}\n`;
  }
  const sectionText = plan.sections
    .map(
      (row) =>
        `${row.id} tier=${row.tier} status=${row.plannedStatus ?? row.status ?? 'PLANNED'}`,
    )
    .join(', ');
  return `verify plan subject=${plan.subject.kind ?? plan.subject.id ?? plan.subject.manifestName} profile=${plan.profile} mode=${plan.mode} sections=[${sectionText}]\n`;
}

/**
 * @param {object} report
 * @param {{ json?: boolean }} options
 */
export function formatExecutionReport(report, options = {}) {
  if (options.json) {
    return `${JSON.stringify(report, null, 2)}\n`;
  }
  return `${JSON.stringify(report.counts)} exit=${report.exitCode}\nReport: ${report.reportPath}\n`;
}

/**
 * @typedef {{
 *   repoRoot?: string,
 *   write?: (chunk: string) => void,
 *   writeErr?: (chunk: string) => void,
 *   adapters?: Record<string, import('./section.mjs').LiveResourceAdapter>,
 * }} CliIo
 */

/** @param {CliIo} io */
function ioOf(io) {
  return {
    repoRoot: io.repoRoot ?? REPO_ROOT,
    write: io.write ?? ((chunk) => process.stdout.write(chunk)),
    writeErr: io.writeErr ?? ((chunk) => process.stderr.write(chunk)),
  };
}

function planFor(parsed, subject) {
  return buildVerificationPlan({
    subject,
    profile: parsed.profile,
    section: parsed.section,
    live: parsed.live,
  });
}

async function executeSubject(parsed, subject, io) {
  const { repoRoot, write, writeErr } = ioOf(io);
  if (subject.implementationStatus === 'not-implemented') {
    writeErr(`suite not implemented: ${subject.manifestName}\n`);
    return 1;
  }
  const planBuilt = planFor(parsed, subject);
  if (!planBuilt.ok) {
    writeErr(`${planBuilt.message}\n`);
    return planBuilt.exitCode === 1 ? 1 : 2;
  }
  const executionDeps = buildVerificationExecutionDeps(planBuilt.plan, {
    repoRoot,
    adapters: io.adapters,
    progress: (chunk) => writeErr(chunk),
  });
  const executed = await runVerification(planBuilt.plan, executionDeps);
  if (!executed.ok) {
    writeErr(`${executed.message}\n`);
    return executed.exitCode;
  }
  write(formatExecutionReport(executed.report, { json: parsed.json }));
  return executed.exitCode;
}

/**
 * @param {string[]} argv
 * @param {CliIo} [io]
 */
export async function runVerifyCliAsync(argv, io = {}) {
  const { repoRoot, writeErr } = ioOf(io);
  const parsed = parseCliArgs(argv);
  if (!parsed.ok) {
    writeErr(`${parsed.message}\n`);
    return parsed.exitCode;
  }
  if ('command' in parsed) {
    return printCatalog(parsed, io);
  }
  const subjectResolved = resolveSubject(parsed.kind, parsed.name, repoRoot);
  if (!subjectResolved.ok) {
    writeErr(`${subjectResolved.message}\n`);
    return 2;
  }
  if (parsed.plan) {
    return printPlan(parsed, subjectResolved.subject, io);
  }
  return executeSubject(parsed, subjectResolved.subject, io);
}

function printCatalog(parsed, io) {
  const { repoRoot, write } = ioOf(io);
  write(
    formatCatalog(buildVerificationCatalog(repoRoot), { json: parsed.json }),
  );
  return 0;
}

function printPlan(parsed, subject, io) {
  const { write, writeErr } = ioOf(io);
  const planBuilt = planFor(parsed, subject);
  if (!planBuilt.ok) {
    writeErr(`${planBuilt.message}\n`);
    return 2;
  }
  write(formatPlan(planBuilt.plan, { json: parsed.json }));
  return 0;
}

const executionRefusal = (kind) =>
  kind === 'infra'
    ? 'use runVerifyCliAsync for infra execution'
    : 'use runVerifyCliAsync for execution';

/**
 * Sync entry for list/plan paths used in unit tests.
 * @param {string[]} argv
 * @param {CliIo} [io]
 */
export function runVerifyCli(argv, io = {}) {
  const { repoRoot, writeErr } = ioOf(io);
  const parsed = parseCliArgs(argv);
  if (!parsed.ok) {
    writeErr(`${parsed.message}\n`);
    return parsed.exitCode;
  }
  if ('command' in parsed) {
    return printCatalog(parsed, io);
  }
  if (parsed.plan) {
    const subjectResolved = resolveSubject(parsed.kind, parsed.name, repoRoot);
    if (!subjectResolved.ok) {
      writeErr(`${subjectResolved.message}\n`);
      return 2;
    }
    return printPlan(parsed, subjectResolved.subject, io);
  }
  const subjectResolved =
    parsed.kind === 'infra'
      ? undefined
      : resolveSubject(parsed.kind, parsed.name, repoRoot);
  if (subjectResolved?.ok) {
    const { subject } = subjectResolved;
    if (subject.implementationStatus === 'not-implemented') {
      writeErr(`suite not implemented: ${subject.manifestName}\n`);
      return 1;
    }
  }
  throw new Error(executionRefusal(parsed.kind));
}

const IS_CLI_MAIN =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (IS_CLI_MAIN) {
  runVerifyCliAsync(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      process.stderr.write(`${diagnosticMessage(error)}\n`);
      process.exitCode = 1;
    });
}

function diagnosticMessage(error) {
  return error instanceof Error ? error.message : 'verify failed';
}
