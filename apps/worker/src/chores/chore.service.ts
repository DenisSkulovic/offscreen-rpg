import type { startTelemetry } from '@offscreen/observability/startup';
import { readTelemetryConfig } from '@offscreen/observability/config';
import type { Logger } from '@offscreen/observability';
import { ConfigurationError } from '../config/env.errors.js';
import { toFailureFields } from '../host/worker-record.rules.js';
import type {
  Chore,
  ChoreName,
  ChoreReport,
  ChoreWiring,
} from './chore.types.js';

type Environment = Record<string, string | undefined>;
type StartTelemetry = typeof startTelemetry;

/** The scopes of the spans that a command's packages declare (WRK-78). */
const TRACE_SCOPES: readonly string[] = ['offscreen.model-execution'];

/** One run of a command: telemetry around it, what it opened closed again, and its exit status. */
export class ChoreService {
  constructor(
    private readonly startTelemetry: (
      options: Parameters<StartTelemetry>[0],
    ) => Pick<ReturnType<StartTelemetry>, 'shutdown'>,
    private readonly load: () => Promise<ChoreWiring>,
    private readonly exit: (code: number) => void,
  ) {}

  async runCommand(name: ChoreName, env: Environment): Promise<void> {
    let code = 1;
    try {
      const { telemetry, level } = this.openTelemetry(env);
      try {
        code = await this.runRecorded(name, env, level);
      } finally {
        await telemetry.shutdown();
      }
    } catch {
      // Before there is a logger, and of arbitrary text.
      console.error(`${name} could not start`);
    }
    this.exit(code);
  }

  private openTelemetry(env: Environment) {
    const config = readTelemetryConfig(env);
    const telemetry = this.startTelemetry({
      serviceName: 'game-worker',
      enabled: config.enabled,
      endpoint: config.endpoint,
      deployment: config.deployment,
      traces: true,
      admitSpan: (span) =>
        TRACE_SCOPES.includes(span.instrumentationScope.name),
    });
    return { telemetry, level: config.level };
  }

  private async runRecorded(
    name: ChoreName,
    env: Environment,
    level: string,
  ): Promise<number> {
    const wiring = await this.load();
    const logger = wiring.createLogger(level);
    try {
      const report = await this.runPass(await wiring.open(name, env, logger));
      if (!report) {
        return 0;
      }
      logger.info({ command: name, ...report.counts }, 'worker command ended');
      return report.late ? 1 : 0;
    } catch (error) {
      this.record(name, error, logger);
      return 1;
    }
  }

  private async runPass(chore: Chore): Promise<ChoreReport | undefined> {
    try {
      return await chore.pass(new AbortController().signal);
    } finally {
      await chore.close();
    }
  }

  private record(
    name: ChoreName,
    error: unknown,
    logger: Pick<Logger, 'error'>,
  ): void {
    // A configuration refusal names variables only.
    if (error instanceof ConfigurationError) {
      console.error(error.message);
    }
    logger.error(
      { command: name, ...toFailureFields(error) },
      'worker command failed',
    );
  }
}
