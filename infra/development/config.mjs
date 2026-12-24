// Checkout-local development configuration, the command-line entry. No Docker, no network, no port
// selection. `setup` writes the ignored `.env.*` files once (and the native host identity), `emit`
// prints one validated role's variables for scripts/dev.sh (never to a terminal). The work is in
// config/, one file for each subject.
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { setupHost, initializeHostIdentity, ready } from './config/host.mjs';
import { setupService } from './config/services.mjs';
import { playConfigured } from './config/play-files.mjs';
import { setupPlay } from './config/play.mjs';
import { emit } from './config/emit.mjs';

const invoked =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invoked) {
  const root = process.cwd();
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'setup' && args.length === 4) {
      const project = setupHost(root, {
        context: args[0],
        webPort: args[1],
        apiPort: args[2],
        postgresPort: args[3],
      });
      console.log(
        `Created checkout configuration and host identity for project ${project}. Fill GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env.api.`,
      );
    } else if (
      command === 'setup-service' &&
      args.length === 2 &&
      args[0] === 'redis'
    ) {
      const project = setupService(root, 'redis', { port: args[1] });
      console.log(`Created redis configuration for project ${project}.`);
    } else if (
      command === 'setup-service' &&
      args.length === 3 &&
      args[0] === 'temporal'
    ) {
      const project = setupService(root, 'temporal', {
        port: args[1],
        uiPort: args[2],
      });
      console.log(`Created temporal configuration for project ${project}.`);
    } else if (
      command === 'setup-service' &&
      args.length === 3 &&
      args[0] === 'observability'
    ) {
      const project = setupService(root, 'observability', {
        port: args[1],
        uiPort: args[2],
      });
      process.stdout.write(
        `Created observability configuration for project ${project}.\n`,
      );
    } else if (
      command === 'setup-service' &&
      args.length === 2 &&
      args[0] === 'objects'
    ) {
      const project = setupService(root, 'objects', { port: args[1] });
      console.log(
        `Created object storage configuration for project ${project}.`,
      );
    } else if (
      command === 'setup-service' &&
      args.length === 2 &&
      args[0] === 'phoenix'
    ) {
      const project = setupService(root, 'phoenix', { port: args[1] });
      process.stdout.write(
        `Created phoenix configuration for project ${project}.\n`,
      );
    } else if (command === 'setup-play' && args.length === 1) {
      if (playConfigured(root))
        console.log('Story play is already configured.');
      else
        console.log(
          `Created story play configuration for ${setupPlay(root, args[0])}.`,
        );
    } else if (command === 'host-identity' && args.length === 0) {
      const project = initializeHostIdentity(root);
      console.log(`Initialized host identity for project ${project}.`);
    } else if (command === 'ready' && args.length === 0) {
      await ready(root);
      console.log('Host API is ready.');
    } else if (
      command === 'emit' &&
      (args.length === 1 || (args.length === 2 && args[1] === 'admit'))
    ) {
      process.stdout.write(emit(root, args[0], { admit: args.length === 2 }));
    } else {
      throw new Error(
        'usage: config.mjs setup <docker-context> <web-port> <api-port> <postgres-port> | setup-service phoenix <port> | setup-service redis <port> | setup-service temporal <port> <ui-port> | setup-service observability <otlp-port> <grafana-port> | setup-play <worker-health-port> | host-identity | ready | emit <compose|postgres|api|migrate|web|redisPorts|redisProbe|redisRuntime|temporalPorts|phoenixPorts|worker> [admit] | emit admin | emit <observabilityPorts|observabilityActivation|observabilityClient|agentTracingClient>',
      );
    }
  } catch (error) {
    console.error(`dev config: ${error.message}`);
    process.exit(1);
  }
}
