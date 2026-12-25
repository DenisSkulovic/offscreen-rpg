import { serverWithOwnProcess } from '@offscreen/config/vitest/server';
import swc from 'unplugin-swc';
import { mergeConfig } from 'vitest/config';

// These start the real telemetry, or instrument Pino, for their whole process.
const server = serverWithOwnProcess([
  'src/observation/operation-trace.client.spec.ts',
  'src/observation/request-log.middleware.spec.ts',
  'src/observation/request-metrics.middleware.spec.ts',
  'src/observation/request-span.client.spec.ts',
  'src/observation/span-admission.rules.spec.ts',
  'src/observation/telemetry-options.mapper.spec.ts',
]);

export default mergeConfig(server, {
  // NestJS injects by the constructor types that `emitDecoratorMetadata` writes into the code, and
  // Vitest's own transformer writes none. This is the plugin the NestJS documentation names.
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    // Built code is loaded by Node itself, as where the application runs: the hook that puts trace
    // ids into log records does not see a module that Vite has resolved.
    server: { deps: { external: [/\/dist\/src\//] } },
    // Better Auth skips its origin checks when it sees a test environment (API-11), and Vitest
    // declares one. Empty, both variables say nothing, as where the application runs.
    env: { NODE_ENV: '', TEST: '' },
  },
});
