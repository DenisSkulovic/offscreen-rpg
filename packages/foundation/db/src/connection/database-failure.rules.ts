import { TransactionRollbackError } from 'drizzle-orm';

import { textOf } from './statement-error.rules.js';

/** What a failure of the database was. Only after `unanswered` may the statement be stored. */
export interface DatabaseFailure {
  readonly kind:
    | 'no_connection'
    | 'lock_timeout'
    | 'serialization'
    | 'canceled'
    | 'refused'
    | 'unanswered';
  /** The server's code, where the server answered. */
  readonly sqlstate?: string;
}

/** How deep an error is searched; a chain of causes may be a circle. */
const MAX_LAYERS = 5;

const SQLSTATE = /^[0-9A-Z]{5}$/;

const SERVER_KINDS: ReadonlyMap<string, DatabaseFailure['kind']> = new Map([
  // The server takes no connection: it is starting or stopping, or it has no room.
  ['57P03', 'no_connection'],
  ['53300', 'no_connection'],
  ['55P03', 'lock_timeout'],
  ['40001', 'serialization'],
  ['57014', 'canceled'],
  // The server does not know whether the statement was completed.
  ['40003', 'unanswered'],
]);

/**
 * The kind of database failure on the error or what it wraps (DB-80, DB-81); undefined for any
 * other error.
 */
export function readDatabaseFailure(
  error: unknown,
): DatabaseFailure | undefined {
  const layers = readLayers(error);
  for (const [depth, layer] of layers.entries()) {
    const failure = readLayer(layer);
    if (failure?.kind === 'no_connection') {
      // What the server said, where it did, is on a cause of db's own error.
      const sqlstate = layers.slice(depth).map(readSqlstate).find(Boolean);
      return sqlstate === undefined ? failure : { ...failure, sqlstate };
    }
    if (failure !== undefined) {
      return failure;
    }
  }
  return undefined;
}

/** The error and what it wraps, outermost first. */
function readLayers(error: unknown): unknown[] {
  const layers: unknown[] = [];
  let layer = error;
  while (typeof layer === 'object' && layer !== null) {
    layers.push(layer);
    if (layers.length === MAX_LAYERS) {
      break;
    }
    layer = Reflect.get(layer, 'cause');
  }
  return layers;
}

function readLayer(layer: unknown): DatabaseFailure | undefined {
  if (layer instanceof TransactionRollbackError) {
    return { kind: 'refused' };
  }
  const code = textOf(layer, 'code');
  if (code === 'NO_CONNECTION') {
    return { kind: 'no_connection' };
  }
  if (code === 'NO_ANSWER' || code === 'CONNECTION_LOST') {
    return { kind: 'unanswered' };
  }
  const sqlstate = readSqlstate(layer);
  return sqlstate === undefined
    ? undefined
    : { kind: decideServerKind(sqlstate, textOf(layer, 'severity')), sqlstate };
}

/** A code is the server's only where the server's severity stands beside it. */
function readSqlstate(layer: unknown): string | undefined {
  const code = textOf(layer, 'code');
  return code !== undefined &&
    SQLSTATE.test(code) &&
    textOf(layer, 'severity') !== undefined
    ? code
    : undefined;
}

/**
 * Any severity but `ERROR` ends the connection, and class `08` is a failed one: both leave the
 * outcome open. So does a severity in another language, which errs to the safe side.
 */
function decideServerKind(
  sqlstate: string,
  severity: string | undefined,
): DatabaseFailure['kind'] {
  const named = SERVER_KINDS.get(sqlstate);
  if (named === 'no_connection') {
    return named;
  }
  if (severity !== 'ERROR' || sqlstate.startsWith('08')) {
    return 'unanswered';
  }
  return named ?? 'refused';
}
