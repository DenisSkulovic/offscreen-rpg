import {
  classifyRuntimeError,
  createRuntimeLogger,
  defineRuntimeEvents,
  normalizeRuntimeErrorKind,
  RUNTIME_ERROR_KINDS,
} from '@offscreen/runtime-logging';

const CACHE_OPERATIONS = ['connect', 'get', 'set', 'close', 'unknown'] as const;
const STARTUP_STAGES = [
  'configuration',
  'cache',
  'database-connection',
  'application-construction',
  'listen',
] as const;
const CLEANUP_RESOURCES = ['app', 'cache', 'database'] as const;
const PROJECTIONS = ['story-snapshot', 'unknown'] as const;
const D08_PATHS = ['fallback', 'nest'] as const;
const OCCUPIED = ['yes', 'no'] as const;

export const API_LOG_EVENTS = defineRuntimeEvents({
  'api.database.background_error': {
    level: 'error',
    message: 'API database connection failed outside a request.',
  },
  'api.database.listener_cleanup_failed': {
    level: 'error',
    message: 'Story update LISTEN cleanup failed during shutdown.',
    fields: {
      errorKind: {
        required: true,
        values: RUNTIME_ERROR_KINDS,
        promote: 'errorKind',
      },
    },
  },
  'api.cache.adapter_unavailable': {
    level: 'warn',
    message:
      'Optional Redis cache operation failed; database reads remain authoritative.',
    fields: {
      operation: { required: true, values: CACHE_OPERATIONS },
      errorKind: {
        required: true,
        values: RUNTIME_ERROR_KINDS,
        promote: 'errorKind',
      },
    },
  },
  'api.cache.read_fallback': {
    level: 'warn',
    message:
      'Cached projection was unavailable; PostgreSQL fallback is in use.',
    fields: {
      operation: { required: true, values: CACHE_OPERATIONS },
      projection: { required: true, values: PROJECTIONS },
      errorKind: {
        required: true,
        values: RUNTIME_ERROR_KINDS,
        promote: 'errorKind',
      },
    },
  },
  'api.runtime.cleanup_failed': {
    level: 'error',
    message: 'API startup cleanup failed for an acquired resource.',
    fields: {
      resource: { required: false, values: CLEANUP_RESOURCES },
      errorKind: {
        required: true,
        values: RUNTIME_ERROR_KINDS,
        promote: 'errorKind',
      },
    },
  },
  'api.runtime.startup_failed': {
    level: 'error',
    message: 'API startup failed at the reported initialization stage.',
    fields: {
      stage: { required: true, values: STARTUP_STAGES },
      errorKind: {
        required: true,
        values: RUNTIME_ERROR_KINDS,
        promote: 'errorKind',
      },
    },
  },
  'api.d08.drain_started': {
    level: 'info',
    message: 'D08 fixture lane lifecycle.',
    fields: {
      occupied: { required: true, values: OCCUPIED },
    },
  },
  'api.d08.drain_settled': {
    level: 'info',
    message: 'D08 fixture lane lifecycle.',
  },
  'api.d08.database_close_begin': {
    level: 'info',
    message: 'D08 fixture lane drained; closing the database.',
    fields: {
      path: { required: true, values: D08_PATHS },
    },
  },
});

export const apiRuntimeLogger = createRuntimeLogger({
  service: 'api',
  events: API_LOG_EVENTS,
});

export function normalizeCacheOperation(
  value: unknown,
): (typeof CACHE_OPERATIONS)[number] {
  return typeof value === 'string' &&
    (CACHE_OPERATIONS as readonly string[]).includes(value)
    ? (value as (typeof CACHE_OPERATIONS)[number])
    : 'unknown';
}

export function normalizeCacheProjection(value: unknown): 'story-snapshot' | 'unknown' {
  return value === 'story-snapshot' ? 'story-snapshot' : 'unknown';
}

export { classifyRuntimeError, normalizeRuntimeErrorKind };