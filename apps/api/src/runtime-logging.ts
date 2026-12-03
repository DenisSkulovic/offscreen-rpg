import {
  classifyRuntimeError,
  createRuntimeLogger,
  defineRuntimeEvents,
  normalizeRuntimeErrorKind,
  RUNTIME_ERROR_KINDS,
} from '@offscreen/runtime-logging';

const STARTUP_STAGES = ['startup'] as const;

export const API_LOG_EVENTS = defineRuntimeEvents({
  'api.database.background_error': {
    level: 'error',
    message: 'API database connection failed outside a request.',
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
});

export const apiRuntimeLogger = createRuntimeLogger({
  service: 'api',
  events: API_LOG_EVENTS,
});

export { classifyRuntimeError, normalizeRuntimeErrorKind };
