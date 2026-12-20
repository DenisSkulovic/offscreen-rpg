// Specification: the public surface (MEX-22).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

// The package is CommonJS: read it with require to see only its own names.
const require = createRequire(import.meta.url);

test('MEX-22 the main entry exports the step adapter and recovery; ./db exports the table', () => {
  const main = require('@offscreen/model-execution');
  assert.deepEqual(Object.keys(main).sort(), [
    'everyCallAccepted',
    'generateStep',
    'resolveOpenCalls',
  ]);
  const db = require('@offscreen/model-execution/db');
  assert.deepEqual(Object.keys(db).sort(), ['modelCall']);
});
