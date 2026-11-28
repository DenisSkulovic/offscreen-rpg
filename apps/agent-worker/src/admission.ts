/**
 * Admission checks that run before any native Worker acquisition or any
 * client submission: exact namespace identity (native DescribeNamespace) and
 * exact compiled bundle bytes plus build receipt.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { AgentConfig } from './config.js';
import { Refusal } from './diagnostics.js';

export const NAMESPACE_DEADLINE_MS = 5000;
/** temporal.api.enums.v1.NamespaceState.NAMESPACE_STATE_REGISTERED */
const REGISTERED_ENUM = 1;
const REGISTERED_NAME = 'NAMESPACE_STATE_REGISTERED';

/** Exact pins the receipt must carry (mirrors package.json and the Worker bundle build). */
export const EXPECTED_PINS: Readonly<Record<string, string>> = Object.freeze({
  '@ai-sdk/mcp': '2.0.66',
  '@ai-sdk/provider': '4.0.39',
  '@temporalio/activity': '1.24.0',
  '@temporalio/client': '1.24.0',
  '@temporalio/common': '1.24.0',
  '@temporalio/plugin': '1.24.0',
  '@temporalio/vercel-ai-sdk': '2.0.0',
  '@temporalio/worker': '1.24.0',
  '@temporalio/workflow': '1.24.0',
  '@temporalio/workflow-streams': '1.24.0',
  ai: '7.0.183',
  long: '5.3.2',
  protobufjs: '8.7.1',
  zod: '4.6.7',
});

/** Minimal structural view of a Temporal Client used for the namespace probe. */
export interface NamespaceProbeClient {
  readonly connection: {
    withDeadline<T>(deadline: number | Date, fn: () => Promise<T>): Promise<T>;
    readonly workflowService: {
      describeNamespace(request: { namespace: string }): Promise<unknown>;
    };
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/** Scoped 5s deadline with a local timer so a never-settling fake or transport still refuses. */
export async function scoped<T>(ms: number, code: string, fn: () => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const expiry = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Refusal(code)), ms);
    timer.unref();
  });
  try {
    return await Promise.race([fn(), expiry]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function verifyNamespace(
  client: NamespaceProbeClient,
  config: Pick<AgentConfig, 'namespace' | 'namespaceId'>,
  deadlineMs: number = NAMESPACE_DEADLINE_MS,
): Promise<void> {
  let response: unknown;
  try {
    response = await scoped(deadlineMs, 'namespace-deadline', () =>
      client.connection.withDeadline(Date.now() + deadlineMs, () =>
        client.connection.workflowService.describeNamespace({ namespace: config.namespace }),
      ),
    );
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw new Refusal('namespace-unreadable');
  }
  const info = record(record(response)?.namespaceInfo);
  if (info === null) throw new Refusal('namespace-unreadable');
  if (info.name !== config.namespace || info.id !== config.namespaceId) {
    throw new Refusal('namespace-mismatch');
  }
  if (info.state !== REGISTERED_ENUM && info.state !== REGISTERED_NAME) {
    throw new Refusal('namespace-state');
  }
}

export interface BundleAdmission {
  readonly codePath: string;
  readonly bundleSha256: string;
}

export interface BundleFiles {
  readFile(file: string): Promise<Uint8Array>;
}

const nodeFiles: BundleFiles = { readFile };

/** Reads bundle bytes and the 02 receipt; hash and pins must match the config pin exactly. */
export async function verifyBundle(
  config: Pick<AgentConfig, 'bundleSha256'>,
  distDir: string,
  files: BundleFiles = nodeFiles,
): Promise<BundleAdmission> {
  const codePath = path.join(distDir, 'workflow-bundle.js');
  let bytes: Uint8Array;
  let receiptText: string;
  try {
    bytes = await files.readFile(codePath);
    const receiptBytes = await files.readFile(path.join(distDir, 'bundle-receipt.json'));
    if (receiptBytes.length > 65536) throw new Error('size');
    receiptText = Buffer.from(receiptBytes).toString('utf8');
  } catch {
    throw new Refusal('bundle-unreadable');
  }
  let receipt: Record<string, unknown> | null;
  try {
    receipt = record(JSON.parse(receiptText));
  } catch {
    receipt = null;
  }
  if (receipt === null || receipt.format !== 1) throw new Refusal('bundle-receipt-invalid');
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (
    actual !== config.bundleSha256 ||
    receipt.bundleSha256 !== actual ||
    receipt.bundleBytes !== bytes.length
  ) {
    throw new Refusal('bundle-hash-mismatch');
  }
  const pins = record(receipt.pins);
  if (pins === null) throw new Refusal('bundle-pin-mismatch');
  for (const [name, version] of Object.entries(EXPECTED_PINS)) {
    if (pins[name] !== version) throw new Refusal('bundle-pin-mismatch');
  }
  return { codePath, bundleSha256: actual };
}
