import { Client, Connection } from '@temporalio/client';
import type { ConnectionOptions } from '@temporalio/client';

/**
 * Client-only ownership of one lazy Temporal Connection and its Client.
 *
 * Contract (process owner):
 * - Creation is synchronous and performs no I/O beyond Connection.lazy; nothing
 *   happens at import.
 * - connect() runs one ensureConnected and yields one Client; repeated calls
 *   share the same promise. It rejects after close() has been requested.
 * - close() is memoized and closes the exact acquired Connection once.
 * - The owner must await settlement of every borrower/acquisition (including
 *   the connect() promise) before calling close(); close() does not wait for
 *   or cancel them.
 * - If connect() rejects, the caller still owns the handle and must still call
 *   close(); the owner never closes behind the caller.
 * - No default or fallback namespace, no runtime install, no Worker import.
 */
export interface ClientConnectionOptions {
  readonly address: string;
  readonly namespace: string;
  /** Finite, positive milliseconds. */
  readonly connectTimeout: number;
  readonly interceptors?: ConnectionOptions['interceptors'];
  readonly channelArgs?: ConnectionOptions['channelArgs'];
}

export interface ClientConnectionOwner {
  readonly connection: Connection;
  connect(): Promise<Client>;
  close(): Promise<void>;
}

function requireText(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`temporal-runtime: ${name} must be a nonempty string`);
  }
  return value.trim();
}

export function createClientConnection(options: ClientConnectionOptions): ClientConnectionOwner {
  if (typeof options !== 'object' || options === null) {
    throw new Error('temporal-runtime: options must be an object');
  }
  const address = requireText(options.address, 'address');
  const namespace = requireText(options.namespace, 'namespace');
  const timeout = options.connectTimeout;
  if (typeof timeout !== 'number' || !Number.isFinite(timeout) || timeout <= 0) {
    throw new Error('temporal-runtime: connectTimeout must be a finite positive number of milliseconds');
  }

  const connection = Connection.lazy({
    address,
    connectTimeout: timeout,
    ...(options.interceptors !== undefined ? { interceptors: options.interceptors } : {}),
    ...(options.channelArgs !== undefined ? { channelArgs: options.channelArgs } : {}),
  });

  let connectPromise: Promise<Client> | undefined;
  let closePromise: Promise<void> | undefined;

  return {
    connection,
    connect(): Promise<Client> {
      if (closePromise) return Promise.reject(new Error('temporal-runtime: client connection is closed'));
      connectPromise ??= connection.ensureConnected().then(() => new Client({ connection, namespace }));
      return connectPromise;
    },
    close(): Promise<void> {
      closePromise ??= connection.close();
      return closePromise;
    },
  };
}

/** temporal.api.enums.v1.NamespaceState.NAMESPACE_STATE_REGISTERED */
const REGISTERED_ENUM = 1;
const REGISTERED_NAME = 'NAMESPACE_STATE_REGISTERED';

export type NamespaceRefusalCode = 'namespace-unreadable' | 'namespace-mismatch' | 'namespace-state';

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/**
 * Pure assertion over a DescribeNamespace response: exact name, id and
 * REGISTERED state. Returns null when admitted, otherwise a refusal code.
 */
export function namespaceRefusal(
  response: unknown,
  expected: { readonly namespace: string; readonly namespaceId: string },
): NamespaceRefusalCode | null {
  const info = asRecord(asRecord(response)?.namespaceInfo);
  if (info === null) return 'namespace-unreadable';
  if (info.name !== expected.namespace || info.id !== expected.namespaceId) return 'namespace-mismatch';
  if (info.state !== REGISTERED_ENUM && info.state !== REGISTERED_NAME) return 'namespace-state';
  return null;
}
