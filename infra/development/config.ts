// Checkout-local development configuration, the command-line entry. No Docker, no network, no port
// selection. `setup` writes the ignored `.env.*` files once (and the native host identity), `emit`
// prints one validated role's variables for scripts/dev.sh (never to a terminal). The work is in
// config/, one file for each subject.
import process from 'node:process';
import { setupHost, initializeHostIdentity, ready } from './config/host.ts';
import { identityAbsent } from './host-identity.ts';
import { isServiceRequest, setupService } from './config/services.ts';
import { playConfigured } from './config/play-files.ts';
import { setupPlay } from './config/play.ts';
import { emit } from './config/emit.ts';
import { messageOf } from './errors.ts';

const USAGE =
  'usage: config.ts setup <docker-context> <web-port> <api-port> <postgres-port> | setup-service phoenix <port> | setup-service redis <port> | setup-service rabbitmq <port> <management-port> | setup-service temporal <port> <ui-port> | setup-service observability <otlp-port> <grafana-port> | setup-play <worker-health-port> | host-identity | ready | emit <compose|postgres|api|migrate|web|redisPorts|redisProbe|redisRuntime|rabbitmqPorts|rabbitmqApi|rabbitmqBillingWorker|rabbitmqDeveloper|temporalPorts|phoenixPorts|worker> [admit] | emit admin | emit <observabilityPorts|observabilityActivation|observabilityClient|agentTracingClient>';

type Arguments = readonly (string | undefined)[];

/** Each command's answer for standard output; undefined when its arguments are not its own. */
const COMMANDS: Readonly<
  Record<
    string,
    (
      root: string,
      args: Arguments,
    ) => string | undefined | Promise<string | undefined>
  >
> = {
  setup(root, args) {
    if (args.length !== 4) {
      return undefined;
    }
    const [context, webPort, apiPort, postgresPort] = args;
    const project = setupHost(root, {
      context,
      webPort,
      apiPort,
      postgresPort,
    });
    return `Created checkout configuration and host identity for project ${project}. Fill GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env.api.\n`;
  },
  'setup-service'(root, [service, ...ports]) {
    if (!isServiceRequest(service, ports)) {
      return undefined;
    }
    const project = setupService(root, service, ...ports);
    const what = service === 'objects' ? 'object storage' : service;
    return `Created ${what} configuration for project ${project}.\n`;
  },
  'setup-play'(root, args) {
    if (args.length !== 1) {
      return undefined;
    }
    return playConfigured(root)
      ? 'Story play is already configured.\n'
      : `Created story play configuration for ${setupPlay(root, args[0])}.\n`;
  },
  'host-identity'(root, args) {
    if (args.length !== 0) {
      return undefined;
    }
    const renews = !identityAbsent(root);
    const project = initializeHostIdentity(root);
    return renews
      ? `Replaced the certificate and key of project ${project}. Restart pnpm dev if it runs.\n`
      : `Initialized host identity for project ${project}.\n`;
  },
  async ready(root, args) {
    if (args.length !== 0) {
      return undefined;
    }
    await ready(root);
    return 'Host API is ready.\n';
  },
  emit(root, [role, action, ...rest]) {
    if (
      role === undefined ||
      (action !== undefined && action !== 'admit') ||
      rest.length > 0
    ) {
      return undefined;
    }
    return emit(root, role, { admit: action === 'admit' });
  },
};

try {
  const [command = '', ...args] = process.argv.slice(2);
  const run = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : undefined;
  const answer = await run?.(process.cwd(), args);
  if (answer === undefined) {
    throw new Error(USAGE);
  }
  process.stdout.write(answer);
} catch (error) {
  console.error(`dev config: ${messageOf(error)}`);
  process.exit(1);
}
