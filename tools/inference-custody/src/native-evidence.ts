import { createHash } from 'node:crypto';

type NativeRunBinding = Readonly<{
  namespaceId: string;
  namespaceName: string;
  workflowId: string;
  runNativeId: string;
  workflowType: string;
  taskQueue: string;
}>;

type TerminalStatus =
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'terminated'
  | 'timed-out';

export type TerminalEvidence = Readonly<{
  native: NativeRunBinding;
  status: TerminalStatus;
  observedAtMs: number;
  evidenceDigest: string;
}>;

/** Selected per-RPC contract: namespace and Run description each bounded. */
const NATIVE_RPC_TIMEOUT_MS = 5_000;

const TERMINAL_STATUSES = new Map<string, TerminalStatus>([
  ['COMPLETED', 'completed'],
  ['FAILED', 'failed'],
  ['CANCELLED', 'cancelled'],
  ['TERMINATED', 'terminated'],
  ['TIMED_OUT', 'timed-out'],
]);

export type NativeTemporalClient = Readonly<{
  workflowService: Readonly<{
    describeNamespace: (
      request: Readonly<{ namespace: string }>,
    ) => Promise<
      Readonly<{
        namespaceInfo?: Readonly<{ name?: string; id?: string }>;
      }>
    >;
  }>;
  workflow: Readonly<{
    getHandle: (
      workflowId: string,
      runId: string,
      options: Readonly<{ followRuns: false }>,
    ) => Readonly<{
      describe: () => Promise<
        Readonly<{
          workflowId: string;
          runId: string;
          status: Readonly<{ name?: string }>;
          closeTime?: Date;
        }>
      >;
    }>;
  }>;
}>;

function digestTerminalFacts(
  binding: NativeRunBinding,
  status: TerminalStatus,
  closeTimeMs: number | null,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        namespaceId: binding.namespaceId,
        namespaceName: binding.namespaceName,
        workflowId: binding.workflowId,
        runNativeId: binding.runNativeId,
        workflowType: binding.workflowType,
        taskQueue: binding.taskQueue,
        status,
        closeTimeMs,
      }),
    )
    .digest('hex');
}

function withDescribeTimeout<T>(
  run: () => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new Error('aborted'));
      return;
    }
    const onAbort = () => {
      reject(signal.reason ?? new Error('aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    run()
      .then(resolve, reject)
      .finally(() => {
        signal.removeEventListener('abort', onAbort);
      });
  });
}

export async function verifyNativeTerminal(
  client: NativeTemporalClient | null | undefined,
  binding: NativeRunBinding,
): Promise<TerminalEvidence | null> {
  if (client === null || client === undefined) {
    return null;
  }

  try {
    const namespace = await withDescribeTimeout(
      () =>
        client.workflowService.describeNamespace({
          namespace: binding.namespaceName,
        }),
      AbortSignal.timeout(NATIVE_RPC_TIMEOUT_MS),
    );
    const info = namespace.namespaceInfo;
    if (
      info?.name !== binding.namespaceName ||
      info?.id !== binding.namespaceId
    ) {
      return null;
    }

    const handle = client.workflow.getHandle(
      binding.workflowId,
      binding.runNativeId,
      { followRuns: false },
    );
    const description = await withDescribeTimeout(
      () => handle.describe(),
      AbortSignal.timeout(NATIVE_RPC_TIMEOUT_MS),
    );

    if (
      description.workflowId !== binding.workflowId ||
      description.runId !== binding.runNativeId
    ) {
      return null;
    }

    const statusName = description.status.name;
    if (typeof statusName !== 'string') {
      return null;
    }
    const mapped = TERMINAL_STATUSES.get(statusName);
    if (mapped === undefined) {
      return null;
    }

    const closeTimeMs =
      description.closeTime instanceof Date &&
      Number.isFinite(description.closeTime.getTime())
        ? description.closeTime.getTime()
        : null;
    const observedAtMs = closeTimeMs ?? Date.now();

    return Object.freeze({
      native: Object.freeze({ ...binding }),
      status: mapped,
      observedAtMs,
      evidenceDigest: digestTerminalFacts(binding, mapped, closeTimeMs),
    });
  } catch {
    return null;
  }
}