import { serverWithOwnProcess } from '@offscreen/config/vitest/server';

// These start the real telemetry for their whole process.
export default serverWithOwnProcess([
  'src/telemetry/node-sdk.client.spec.ts',
  'test/public/telemetry.test.ts',
]);
