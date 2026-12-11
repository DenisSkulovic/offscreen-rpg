// Test-only child for API-60: the API's fatal-error handling, then a rejection nothing handles.
// Deliberately outside the `test/*.test.mjs` glob.
import { createLogger } from '@offscreen/observability';
import { exitOnFatalError } from '../../dist/src/bootstrap/process-lifecycle.js';

exitOnFatalError(createLogger({ serviceName: 'game-api', level: 'info' }));
void Promise.reject(new Error('SECRET-CANARY'));
