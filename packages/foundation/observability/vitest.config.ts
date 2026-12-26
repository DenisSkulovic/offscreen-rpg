import { serverWithOwnProcess } from '@offscreen/config/vitest/server';

// These start the real telemetry for their whole process.
export default serverWithOwnProcess([
  'src/spans/planned-span.client.spec.ts',
  'src/telemetry/node-sdk.client.spec.ts',
  'test/public/telemetry.test.ts',
]);
