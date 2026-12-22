// Preloaded before the built entry: replaces the telemetry SDK and the host module, so the
// entry's own handling of them runs unchanged. FAKE_HOST picks how the host behaves.
import { registerHooks } from 'node:module';
import process from 'node:process';

const moduleOf = (source) => ({
  url: `data:text/javascript,${encodeURIComponent(source)}`,
  shortCircuit: true,
});

// Shutdown reports only after a delay: an exit that does not await it loses the line.
const telemetry = `
  import process from 'node:process';
  import { setTimeout } from 'node:timers/promises';
  export const startTelemetry = ({ admitSpan }) => ({
    async shutdown() {
      if (process.env.PRINT_SCOPES) {
        const admitted = process.env.PRINT_SCOPES.split(',').filter((name) =>
          admitSpan({ instrumentationScope: { name } }),
        );
        process.stdout.write(admitted.join(','));
      }
      await setTimeout(100);
      process.stderr.write('telemetry shut down\\n');
    },
  });`;

const hosts = {
  succeeds: 'export const run = async () => true;',
  fails: 'export const run = async () => false;',
  throws:
    "export const run = async () => { throw new Error('secret-canary'); };",
  unloadable: "throw new Error('secret-canary');",
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@offscreen/observability/startup')
      return moduleOf(telemetry);
    if (specifier === './host.js')
      return moduleOf(hosts[process.env.FAKE_HOST]);
    return nextResolve(specifier, context);
  },
});
