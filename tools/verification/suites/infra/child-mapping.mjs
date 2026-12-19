import { infraScenarioHasFixtureProof } from './manifest.mjs';

/**
 * @param {{ status?: string, reason?: string | null, detail?: string | null }} outcome
 */
export function engineChildOutcome(outcome) {
  const status = outcome.status ?? 'FAIL';
  if (!['PASS', 'FAIL', 'BLOCKED', 'NOT-RUN', 'TIMEOUT'].includes(status)) {
    return {
      status: 'FAIL',
      reason: 'invalid-child-result',
      reasonCode: 'invalid-child-result',
    };
  }
  return {
    status,
    reason: typeof outcome.reason === 'string' ? outcome.reason : null,
    reasonCode: typeof outcome.reason === 'string' ? outcome.reason : null,
  };
}

/**
 * @param {string} sourceCoverage
 */
function mapSourceCoverage(sourceCoverage) {
  if (sourceCoverage === 'COVERED') return { status: 'PASS' };
  if (sourceCoverage === 'BLOCKED') return { status: 'BLOCKED' };
  if (sourceCoverage === 'GAP') return { status: 'FAIL', reason: 'source-gap' };
  if (sourceCoverage === 'NOT-RUN') {
    return { status: 'NOT-RUN', reason: 'not-in-source-suite' };
  }
  return {
    status: 'FAIL',
    reason: 'invalid-child-result',
    reasonCode: 'invalid-child-result',
  };
}

/**
 * @param {Array<{ status?: string }>} observations
 */
function aggregateObservationStatus(observations) {
  if (!Array.isArray(observations) || observations.length === 0) {
    return { status: 'NOT-RUN', reason: 'no-observations' };
  }
  const statuses = observations.map((row) => row.status ?? 'FAIL');
  if (statuses.some((status) => status === 'FAIL' || status === 'TIMEOUT')) {
    return { status: 'FAIL', reason: 'fixture-observation-failed' };
  }
  if (statuses.some((status) => status === 'BLOCKED')) {
    return { status: 'BLOCKED', reason: 'fixture-blocked' };
  }
  if (statuses.every((status) => status === 'PASS')) {
    return { status: 'PASS' };
  }
  return {
    status: 'FAIL',
    reason: 'invalid-child-result',
    reasonCode: 'invalid-child-result',
  };
}

const missingScenario = () => ({
  status: 'NOT-RUN',
  reason: 'missing-scenario-in-child-report',
  reasonCode: 'missing-scenario-in-child-report',
});

function mapSourceScenario(childReport, scenarioId) {
  const scenarios = Array.isArray(childReport.scenarios)
    ? childReport.scenarios
    : [];
  const row = scenarios.find((entry) => entry.id === scenarioId);
  if (!row) return missingScenario();
  if (row.sourceCoverage) return mapSourceCoverage(row.sourceCoverage);
  if (row.liveStatus === 'NOT-RUN') {
    return { status: 'NOT-RUN', reason: 'live-not-run' };
  }
  return {
    status: 'FAIL',
    reason: 'invalid-child-result',
    reasonCode: 'invalid-child-result',
  };
}

function mapDiagnosticScenario(childReport, scenarioId) {
  const capabilities = Array.isArray(childReport.capabilities)
    ? childReport.capabilities
    : [];
  const capability = capabilities.find((entry) => entry.id === scenarioId);
  if (!capability) return missingScenario();
  if (!infraScenarioHasFixtureProof(scenarioId)) {
    const hasObservations =
      Array.isArray(capability.observations) &&
      capability.observations.length > 0;
    return {
      status: 'NOT-RUN',
      reason: hasObservations
        ? 'live-acceptance-not-run'
        : 'live-not-authorized',
      reasonCode: 'live-not-authorized',
    };
  }
  return engineChildOutcome(
    aggregateObservationStatus(capability.observations),
  );
}

/**
 * @param {'source' | 'diagnostic'} childSuite
 * @param {object} childReport
 * @param {string} scenarioId
 * @param {boolean} _live
 */
export function mapInfraScenarioFromChild(
  childSuite,
  childReport,
  scenarioId,
  _live,
) {
  return childSuite === 'source'
    ? mapSourceScenario(childReport, scenarioId)
    : mapDiagnosticScenario(childReport, scenarioId);
}
