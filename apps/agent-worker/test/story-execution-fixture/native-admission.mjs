// D06 E1 native admission and resource acquisition (D6-N03 T02). Test-only; nothing runs on import. The launcher owns
// the lease, the journal and the cleanup deadline; this module only performs the ordered, journaled acquisition of the
// native resources and records EACH ONE through `record` the instant it exists, so a later failure, timeout or a late
// completion can never leave an unowned namespace, connection or host. Every authority boundary (admission target,
// forward, service, lease, namespace identity, artifact identity) is rechecked by the launcher-supplied `gate`.

export const NAMESPACE_PREFIX = 'offscreen-agent-poc-';
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const RETENTION_SECONDS = 86400;
/** No retries, one bounded receive size: the same settings every native client connection must carry. */
export const CLIENT_CONNECTION_SETTINGS = Object.freeze({
  connectTimeout: 5000,
  interceptors: Object.freeze([]),
  channelArgs: Object.freeze({
    'grpc.enable_retries': 0,
    'grpc.max_receive_message_length': 1048576,
  }),
});

export class NativeAdmissionRefusal extends Error {
  constructor(code, detail = {}) {
    super(code);
    this.name = 'NativeAdmissionRefusal';
    this.code = code;
    this.detail = detail;
  }
}
const refuse = (code, detail) => {
  throw new NativeAdmissionRefusal(code, detail);
};

/** Fresh namespace name derived only from the run UUID; no caller-supplied or adopted namespace exists. */
export function namespaceNameFor(runId) {
  if (!UUID_V4.test(runId ?? '')) refuse('run-id');
  return `${NAMESPACE_PREFIX}${runId.replaceAll('-', '')}`;
}

const REGISTERED = new Set([1, 'NAMESPACE_STATE_REGISTERED']);
const num = (v) => Number(v?.toString?.() ?? v);

/** Strict endpoint observation: exactly the admitted name and ID, Registered, one-day retention. */
export function assertEndpointNamespace(described, issued) {
  const info = described?.namespaceInfo;
  const seconds = num(
    described?.config?.workflowExecutionRetentionTtl?.seconds,
  );
  if (info?.name !== issued.name) refuse('endpoint-namespace-name');
  if (info?.id !== issued.id) refuse('endpoint-namespace-id');
  if (!REGISTERED.has(info?.state)) refuse('endpoint-namespace-state');
  if (seconds !== RETENTION_SECONDS) refuse('endpoint-namespace-retention');
}

/**
 * Ordered acquisition. `nat` is the injected native adapter set (real in the CLI, fake offline):
 *   buildBundle, createNamespace, assertNamespace, createClientConnection, openTemporalHost.
 * `gate()` rechecks the suite budget/expiry latch AND every authority boundary; it is called before each stage and
 * after each await, so a late completion never authorizes a later stage.
 */
export async function acquireNativeResources({
  admission,
  runId,
  sourceSha,
  checkout,
  nat,
  record,
  gate,
}) {
  const m = admission.manifest;
  gate();
  const bundle = await nat.buildBundle({ repoRoot: checkout, sourceSha });
  record('bundle', bundle);
  gate();

  const name = namespaceNameFor(runId);
  // Intent is durable BEFORE the mutation, after a fresh read-only preflight and lease recheck (admission-owned).
  const intent = admission.journalNamespaceIntent({
    namespace: name,
    retentionDays: 1,
    target: m.temporal.target.contextName,
  });
  record('namespace-intent', { name, intent });
  let issued;
  try {
    // The admitted explicit-kubeconfig runner and the manifest's own expected target; never a caller namespace.
    issued = await nat.createNamespace('dev', name, {
      authorized: true,
      retentionDays: 1,
      expectedTarget: m.temporal.target,
      run: admission.run,
    });
  } catch (error) {
    const residual = error?.residualName ?? null;
    record('namespace-failed', {
      name,
      code: String(error?.code ?? 'unknown'),
      residual,
    });
    try {
      admission.journal.outcome(intent, 'namespace-create', {
        outcome: residual === null ? 'refused' : 'uncertain',
        code: String(error?.code ?? 'unknown'),
        residual,
      });
    } catch {
      /* a latched journal already fails the run */
    }
    throw error; // never retried, never deleted
  }
  record('namespace', issued); // the actual WeakSet-issued object, retained as is
  admission.journal.outcome(intent, 'namespace-create', {
    outcome: 'created',
    id: issued.id,
    retentionSeconds: issued.retentionSeconds,
  });
  gate();
  nat.assertNamespace(issued, { run: admission.run });
  if (issued.name !== name || issued.retentionSeconds !== RETENTION_SECONDS)
    refuse('namespace-admission-mismatch');

  // The operator-owned loopback forward the admission verified (NOT target.port, which is the cluster API port).
  const fwd = m.temporal.forward;
  const address = `${fwd.localAddress}:${fwd.localPort}`;
  // Client-only connection: relay, direct and proof starts, ownership verification and scenario history. The host's
  // own client is never a submission route.
  const owner = nat.createClientConnection({
    address,
    namespace: name,
    ...CLIENT_CONNECTION_SETTINGS,
  });
  record('client-owner', owner);
  const client = await owner.connect();
  gate();
  record('client', client);
  const described = await client.workflowService.describeNamespace({
    namespace: name,
  });
  assertEndpointNamespace(described, issued);
  gate();
  const host = await nat.openTemporalHost({ address, namespace: name });
  record('host', host);
  gate();
  return Object.freeze({ bundle, issued, owner, client, host, name, address });
}
