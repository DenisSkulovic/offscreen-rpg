// D06 E1 proof-only Workflow entry (16 T01; CONSTRUCTION 7.2). Bundled ONLY by the fixed negative-proof profile
// (`buildProofBundleForQualification`); the normal builder never imports it. Workflow-safe: imports nothing but
// @temporalio/workflow. Schedules exactly one remote `publish` Activity with the exact result reference. It has no
// gate, no other Activity and no start-binding check, so it can only be started by the qualification composition.
import { ApplicationFailure, proxyActivities } from '@temporalio/workflow';

const LOCAL_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA = /^[0-9a-f]{64}$/;

// Ordinary step bounds (same numbers as the normal publish Activity: 10s / 45s / 3 attempts / 1s..5s).
const BOUNDS = {
  startToCloseTimeout: '10s',
  scheduleToCloseTimeout: '45s',
  retry: { initialInterval: '1s', maximumInterval: '5s', maximumAttempts: 3 },
};

const exact = proxyActivities({ ...BOUNDS, activityId: 'fixture.publish.v1' });
const wrong = proxyActivities({
  ...BOUNDS,
  activityId: 'fixture.publish-wrong.v1',
});

/**
 * Strict decode of the one fixed array
 * [operationId,missionId,prepareSha,deliveryId,deliverySha,bodySha,sealSha,resultSha,activityCoordinate].
 * Returns the exact typed ResultRef and selector, or null.
 */
function decode(raw) {
  if (!Array.isArray(raw) || raw.length !== 9) return null;
  const [
    operationId,
    missionId,
    prepareSha,
    deliveryId,
    deliverySha,
    bodySha,
    sealSha,
    resultSha,
    coordinate,
  ] = raw;
  const ids = [operationId, missionId, deliveryId];
  const shas = [prepareSha, deliverySha, bodySha, sealSha, resultSha];
  if (!ids.every((v) => typeof v === 'string' && LOCAL_ID.test(v))) return null;
  if (!shas.every((v) => typeof v === 'string' && SHA.test(v))) return null;
  if (coordinate !== 'exact' && coordinate !== 'wrong-id') return null;
  return {
    result: {
      operationId,
      missionId,
      prepareSha,
      deliveryId,
      deliverySha,
      bodySha,
      sealSha,
      resultSha,
    },
    coordinate,
  };
}

async function proofPublish(raw) {
  const decoded = decode(raw);
  if (decoded === null)
    throw ApplicationFailure.nonRetryable('invalid-start', 'D6:invalid-input');
  const proxy = decoded.coordinate === 'exact' ? exact : wrong;
  const receipt = await proxy.publish(decoded.result);
  return { status: 'published', receipt };
}

// Two fixed Workflow types (names are the registered Workflow types). The wrong-type variant has identical
// behaviour; only the native workflowType context differs for the provenance discriminator.
export async function storyExecutionFixtureV1(raw) {
  return proofPublish(raw);
}
export async function storyExecutionFixtureWrongTypeV1(raw) {
  return proofPublish(raw);
}
