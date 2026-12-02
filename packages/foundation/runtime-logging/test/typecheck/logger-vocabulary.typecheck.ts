import {
  createRuntimeLogger,
  defineRuntimeEvents,
  RUNTIME_ERROR_KINDS,
} from '../../src/index.js';

const EVENTS = defineRuntimeEvents({
  'api.proof.event': {
    level: 'error',
    message: 'Proof event.',
    fields: {
      stage: { required: true, values: ['configuration', 'listen'] as const },
      errorKind: {
        required: true,
        values: RUNTIME_ERROR_KINDS,
        promote: 'errorKind',
      },
    },
  },
});

const logger = createRuntimeLogger({
  service: 'api',
  events: EVENTS,
});

logger.emit('api.proof.event', {
  stage: 'configuration',
  errorKind: 'TypeError',
});

logger.emit('api.proof.event', {
  // @ts-expect-error invalid stage vocabulary
  stage: 'bogus',
  errorKind: 'TypeError',
});

// @ts-expect-error missing required field
logger.emit('api.proof.event', {
  errorKind: 'TypeError',
});