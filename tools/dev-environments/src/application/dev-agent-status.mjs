// Read-only assembly of the optional agent-worker status input for the
// selected v2 status route. Classification stays in dev-agent-observation.mjs
// (classifyAgentWorker); this module only gathers the real inputs and refuses
// to guess: any unreadable input is passed on as an unhealthy classification.
import { assertSessionAgentWorkerMatchesRecord } from '../domain/dev-environment-session.mjs';
import {
  collectAgentWorkerObservation,
  loadFrozenAgentManifest,
  obtainAgentImageProof,
} from './dev-agent-observation.mjs';
import { readSelectedAgentRecord } from './dev-agent-park.mjs';
import { AGENT_DEPLOYMENT } from './dev-agent-startup.mjs';

const DEV_CLUSTER = 'kind-offscreen-dev';

/**
 * One read-only listing: is an agent-worker Deployment present with no durable
 * record? A failed read cannot prove inventory and leaves the default view.
 */
function unownedAgentDeployment(namespace, run) {
  try {
    const r = run(['--context', DEV_CLUSTER, '-n', namespace, 'get', 'deployments', '-o', 'json']);
    if (r?.status !== 0) return false;
    const items = JSON.parse(String(r.stdout ?? '')).items ?? [];
    return items.some((d) => d?.metadata?.name === AGENT_DEPLOYMENT);
  } catch {
    return false;
  }
}

/**
 * Build the `agentWorker` input for collectSelectedSlotReadiness.
 * Returns null (default six-role view) only when there is no durable record and
 * no unowned agent-worker Deployment.
 *
 * @param {{
 *   owner: { slotId: string, namespace: string },
 *   registryRoot: string,
 *   sessionRoot: string,
 *   session: any,
 *   run: (args: string[]) => any,
 *   readRecord?: typeof readSelectedAgentRecord,
 *   collect?: typeof collectAgentWorkerObservation,
 *   loadManifest?: typeof loadFrozenAgentManifest,
 *   verifyImage?: (binding: object) => object,
 * }} input
 */
export function collectAgentWorkerStatusInput(input) {
  const { owner, registryRoot, sessionRoot, run } = input;
  const readRecord = input.readRecord ?? readSelectedAgentRecord;
  const collect = input.collect ?? collectAgentWorkerObservation;
  const loadManifest = input.loadManifest ?? loadFrozenAgentManifest;
  let record;
  try {
    record = readRecord(registryRoot, owner);
  } catch {
    // Unreadable durable state refuses healthy status (classifier: record-invalid).
    return { record: { unreadable: true }, observation: { ok: false } };
  }
  if (record === null || record === undefined) {
    return unownedAgentDeployment(owner.namespace, run) ? { unowned: true } : null;
  }
  let observation;
  try {
    observation = collect({ namespace: owner.namespace, run });
  } catch {
    observation = { ok: false };
  }
  let manifest = null;
  try {
    manifest = loadManifest({ sessionRoot, slotId: owner.slotId, record });
  } catch {
    manifest = null;
  }
  // Only a session whose selection matches the durable record supplies a generation.
  let sessionAgent;
  try {
    sessionAgent =
      assertSessionAgentWorkerMatchesRecord(input.session ?? null, {
        slotId: owner.slotId,
        agentWorker: record,
      }) ?? undefined;
  } catch {
    sessionAgent = undefined;
  }
  // One fresh read-only image proof per requested active status. Any failure is
  // a missing proof (non-ready); never defaulted from stored or tag identity.
  const imageProof =
    record?.phase === 'active' && observation?.ok === true
      ? obtainAgentImageProof(input.verifyImage, record.binding)
      : null;
  return { record, observation, manifest, session: sessionAgent, imageProof };
}
