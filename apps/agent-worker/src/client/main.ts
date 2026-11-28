/**
 * Trusted developer CLI: `submit UUID`, `reconcile UUID` (stdin text) and
 * `get UUID RUN_UUID`. Own client-only connection, closed exactly once. Result
 * is one JSON classification on stdout; safe identifiers go to stderr.
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client, Connection } from '@temporalio/client';
import { verifyNamespace, type NamespaceProbeClient } from '../admission.js';
import { parseConfig, type AgentConfig } from '../config.js';
import { classify, Refusal } from '../diagnostics.js';
import {
  get,
  isRunId,
  readBoundedText,
  reconcile,
  submit,
  type ExecClient,
  type ExecutionResult,
} from './execution.js';

export const PROCESS_DEADLINE_MS = 45_000;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface ConnectedClient {
  readonly client: ExecClient & NamespaceProbeClient;
  close(): Promise<void>;
}

export interface CliDeps {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stdin: AsyncIterable<Uint8Array | string>;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  connect(config: AgentConfig): Promise<ConnectedClient>;
  readonly processDeadlineMs?: number;
  readonly rpcMs?: number;
  readonly windowMs?: number;
  readonly graceMs?: number;
}

export async function connectNative(config: AgentConfig): Promise<ConnectedClient> {
  const connection = await Connection.connect({ address: config.address, connectTimeout: '5s' });
  const client = new Client({ connection, namespace: config.namespace });
  return { client: client as unknown as ExecClient & NamespaceProbeClient, close: () => connection.close() };
}

function exitFor(result: ExecutionResult): number {
  return result.classification === 'completed' || result.classification === 'denied' ? 0 : 1;
}

export async function runCli(deps: CliDeps): Promise<number> {
  const emit = (result: ExecutionResult): void => deps.stdout(`${JSON.stringify(result)}\n`);
  const [command, uuid, runArg, ...rest] = deps.argv;
  const needsInput = command === 'submit' || command === 'reconcile';
  const validArgs =
    typeof uuid === 'string' &&
    UUID_V4.test(uuid) &&
    rest.length === 0 &&
    ((needsInput && runArg === undefined) || (command === 'get' && typeof runArg === 'string' && isRunId(runArg)));
  if (!validArgs) {
    emit({ classification: 'usage', code: 'usage' });
    return 2;
  }

  let hard: NodeJS.Timeout | undefined;
  const deadline = new Promise<ExecutionResult>((resolve) => {
    hard = setTimeout(
      () => resolve({ classification: 'observation-timeout', code: 'process-deadline' }),
      deps.processDeadlineMs ?? PROCESS_DEADLINE_MS,
    );
  });
  let connected: ConnectedClient | undefined;
  const work = (async (): Promise<ExecutionResult> => {
    let config: AgentConfig;
    let input = '';
    try {
      config = parseConfig(deps.env);
      if (needsInput) input = await readBoundedText(deps.stdin);
    } catch (error) {
      return { classification: 'refused', code: classify(error, 'refused') };
    }
    try {
      connected = await deps.connect(config);
      await verifyNamespace(connected.client, config);
    } catch (error) {
      return { classification: 'refused', code: error instanceof Refusal ? error.code : 'connect-failed' };
    }
    const options = {
      queue: config.queue,
      ...(deps.rpcMs === undefined ? {} : { rpcMs: deps.rpcMs }),
      ...(deps.windowMs === undefined ? {} : { windowMs: deps.windowMs }),
      ...(deps.graceMs === undefined ? {} : { graceMs: deps.graceMs }),
      record: (receipt: object) => deps.stderr(`${JSON.stringify(receipt)}\n`),
    };
    if (command === 'submit') return submit(connected.client, uuid, input, options);
    if (command === 'reconcile') return reconcile(connected.client, uuid, input, options);
    return get(connected.client, uuid, runArg as string, options);
  })();
  work.catch(() => undefined);

  const first = await Promise.race([work, deadline]);
  if (hard !== undefined) clearTimeout(hard);
  const timedOut = first.code === 'process-deadline' && first.classification === 'observation-timeout';
  let code = exitFor(first);
  if (!timedOut && connected !== undefined) {
    try {
      await connected.close();
    } catch {
      // Cleanup failure never hides the primary result but forces nonzero.
      code = 1;
      deps.stderr(`${JSON.stringify({ receipt: 'cleanup-failed' })}\n`);
    }
  }
  if (timedOut) code = 1;
  emit(first);
  return code;
}

const entry = process.argv[1];
if (entry !== undefined && realpathSync(entry) === fileURLToPath(import.meta.url)) {
  runCli({
    argv: process.argv.slice(2),
    env: process.env,
    stdin: process.stdin,
    stdout: (text) => void process.stdout.write(text),
    stderr: (text) => void process.stderr.write(text),
    connect: connectNative,
  }).then(
    (code) => process.exit(code),
    () => process.exit(1),
  );
}
