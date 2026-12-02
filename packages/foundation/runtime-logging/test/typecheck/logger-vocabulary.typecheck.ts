import {
  createRuntimeLogger,
  defineRuntimeEvents,
  RUNTIME_ERROR_KINDS,
} from '../../src/index.js';

const EVENTS = defineRuntimeEvents({
  'svc.sample.event': {
    level: 'warn',
    message: 'Sample.',
    fields: {
      operation: { required: true, values: ['get', 'set'] as const },
      errorKind: {
        required: true,
        values: RUNTIME_ERROR_KINDS,
        promote: 'errorKind',
      },
    },
  },
});

const logger = createRuntimeLogger({
  service: 'svc',
  events: EVENTS,
});

logger.emit('svc.sample.event', { operation: 'get', errorKind: 'TypeError' });
// @ts-expect-error unknown event
logger.emit('svc.sample.unknown', {});
// @ts-expect-error invalid field value
logger.emit('svc.sample.event', { operation: 'bad', errorKind: 'TypeError' });
// @ts-expect-error missing required field
logger.emit('svc.sample.event', { operation: 'get' });