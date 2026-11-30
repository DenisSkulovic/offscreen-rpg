// D06 E1 proof-bundle handoff (16 T01; CONSTRUCTION 7.2). Test-only. The compiled builder is imported only when a
// function here is called (nothing connects or builds on import). The proof build and verification happen in the
// SAME qualification process, and the issued verified token is handed to the fixed proof-only generation start:
// no serialized token, no arbitrary receipt, no caller entry/queue/path/profile argument.
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

export const PROOF_QUEUE = 'story-execution-fixture-proof-e1-v1';
export const PROOF_WORKFLOW_TYPES = Object.freeze([
  'storyExecutionFixtureV1',
  'storyExecutionFixtureWrongTypeV1',
]);
export const PROOF_ACTIVITIES = Object.freeze(['publish']);

const BUILD_MODULE = new URL(
  '../../dist/workloads/narrative/build-bundle.js',
  import.meta.url,
);

// The compiled builder module is loaded by the first build call (never on import); verification is synchronous
// because createRunCustody calls verifyProof(token) without awaiting.
let builder = null;

function sameList(a, b) {
  return (
    Array.isArray(a) &&
    a.length === b.length &&
    [...a].sort().every((v, i) => v === [...b].sort()[i])
  );
}

/** Fixed proof build then verify; returns the issued verified object. Native admission: clean exact SHA only. */
export async function buildAndVerifyProofBundle({ repoRoot, sourceSha }) {
  if (typeof repoRoot !== 'string' || !/^[0-9a-f]{40}$/.test(sourceSha ?? ''))
    throw new TypeError('proof bundle: exact repoRoot and source SHA required');
  const mod = await import(BUILD_MODULE);
  builder = mod;
  const built = await mod.buildProofBundleForQualification({
    repoRoot,
    sourceSha,
  });
  const verified = mod.verifyProofBundleForQualification({
    repoRoot,
    sourceSha,
    built,
  });
  verifyProofToken(verified);
  if (verified.clean !== true) throw new Error('proof bundle: dirty receipt');
  return verified;
}

/** Rechecks identity, receipt, bundle bytes and the fixed proof profile. Throws on anything else. */
export function verifyProofToken(token) {
  if (builder === null) throw new Error('proof bundle: builder not loaded');
  builder.assertVerifiedBundle(token, 'negative-proof');
  if (
    token.queue !== PROOF_QUEUE ||
    !sameList(token.workflowTypes, PROOF_WORKFLOW_TYPES) ||
    !sameList(token.activities, PROOF_ACTIVITIES)
  )
    throw new Error('proof bundle: profile mismatch');
  return token;
}

/**
 * Proof-only Worker starter using the SAME actual TemporalHost.startWorker. It registers exactly
 * `{publish: registration.publish}` (the wrapped publish adapter) on the proof queue. Returns the dependency pair
 * for createRunCustody: `{verifyProof, startProofWorker}`.
 */
export function createProofGenerationDeps({ host, registration }) {
  if (typeof host?.startWorker !== 'function')
    throw new TypeError('proof generation: host required');
  if (typeof registration?.publish !== 'function')
    throw new TypeError('proof generation: wrapped publish required');
  return Object.freeze({
    verifyProof: verifyProofToken,
    async startProofWorker(token) {
      verifyProofToken(token);
      const code = readFileSync(token.bundlePath, 'utf8');
      const started = await host.startWorker({
        taskQueue: PROOF_QUEUE,
        workflowBundle: { code },
        activities: { publish: registration.publish },
        maxConcurrentActivityTaskExecutions: 2,
        maxConcurrentWorkflowTaskExecutions: 1,
        maxCachedWorkflows: 4,
      });
      let stopping = null;
      return Object.freeze({
        termination: started.termination,
        stop() {
          stopping ??= (async () => {
            await host.stopWorker();
            await started.termination;
          })();
          return stopping;
        },
      });
    },
  });
}
