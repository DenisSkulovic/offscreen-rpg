#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { assessAcceptance } from './stack-acceptance-assessment.mjs';
import { readLiveStatusObservation } from './stack-observation.mjs';

/**
 * @param {string[]} argv
 * @returns {{ ok: true, mode: 'check' | 'cold' | 'warm', execute: boolean } | { ok: false, exitCode: number, error: string }}
 */
export function resolveAcceptanceArgs(argv) {
  if (argv.includes('--reset') || argv.includes('reset')) {
    return {
      ok: false,
      exitCode: 2,
      error: 'Refusing acceptance: reset is not an acceptance command.',
    };
  }
  const modes = argv.filter(
    (arg) => arg === 'check' || arg === 'cold' || arg === 'warm',
  );
  if (modes.length > 1) {
    return {
      ok: false,
      exitCode: 2,
      error: 'Refusing acceptance: pass only one of check, cold, or warm.',
    };
  }
  const mode = modes[0] ?? 'check';
  if (argv.includes('--execute')) {
    return {
      ok: false,
      exitCode: 2,
      error:
        'Refusing acceptance: this command is read-only and does not accept --execute.',
    };
  }
  return { ok: true, mode, execute: false };
}

/**
 * @param {(argv: string[]) => { status: number | null, stdout?: string, stderr?: string }} runner
 */
export function readAcceptanceContext(runner) {
  const result = runner(['kubectl', 'config', 'current-context']);
  if (result.status !== 0) return null;
  const context = (result.stdout ?? '').trim();
  return context || null;
}

/**
 * Read the loopback anonymous session status. A 401 or 403 is the denied actor.
 * A signed-in player is never invented from this response.
 * @param {(argv: string[]) => { status: number | null, stdout?: string, stderr?: string }} runner
 * @param {string} [origin]
 */
export function probeAnonymousMe(runner, origin = 'http://127.0.0.1:3000') {
  const result = runner([
    'curl',
    '-sS',
    '-o',
    '/dev/null',
    '-w',
    '%{http_code}',
    `${origin}/api/me`,
  ]);
  const code = Number((result.stdout ?? '').trim());
  if (result.status !== 0 || !Number.isInteger(code)) {
    return { origin: null, wrongActorStatus: null };
  }
  return { origin, wrongActorStatus: code };
}

function defaultRunner(argv) {
  const result = spawnSync(argv[0], argv.slice(1), {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

/**
 * @param {ReturnType<typeof assessAcceptance>} report
 */
export function formatAcceptanceReport(report) {
  const lines = [
    `acceptance mode=${report.mode} ok=${report.ok} exit=${report.exitCode}`,
    `elapsed coldMs=${report.durations.coldMs ?? 'null'} warmMs=${report.durations.warmMs ?? 'null'}`,
    `peakMemoryKib=${report.peakMemoryKib ?? 'null'}`,
    `dataReset=${report.dataReset}`,
    ...report.diagnostics,
    ...report.commands.map((argv) => argv.join(' ')),
  ];
  return lines.join('\n');
}

const invokedAsScript =
  process.argv[1] && process.argv[1].endsWith('stack-acceptance.mjs');
if (invokedAsScript) {
  const resolved = resolveAcceptanceArgs(process.argv.slice(2));
  if (!resolved.ok) {
    console.error(resolved.error);
    process.exitCode = resolved.exitCode;
  } else {
    const runner = defaultRunner;
    const context = readAcceptanceContext(runner);
    const live = readLiveStatusObservation(runner);
    const anonymous = probeAnonymousMe(runner);
    const report = assessAcceptance({
      mode: resolved.mode,
      execute: false,
      context,
      apiServerAddress: live.apiServerAddress,
      nodesReady: live.nodesReady,
      migration: live.migration,
      deployments: live.deployments,
      pinnedObjectPresent: live.pinnedObjectPresent,
      importRoots: live.importRoots,
      origin: anonymous.origin,
      actor: null,
      healthOnly: true,
      wrongActorStatus: anonymous.wrongActorStatus,
      storyId: null,
      checkpointId: null,
      durations: {},
      peakMemoryKib: Math.round(process.memoryUsage().rss / 1024),
      composeBootPresent: false,
    });
    const text = formatAcceptanceReport(report);
    if (report.ok) console.log(text);
    else console.error(text);
    console.error(
      'Live player, browser, and Headlamp desktop proof were not attached to this process.',
    );
    process.exitCode = report.ok ? 0 : report.exitCode;
  }
}
