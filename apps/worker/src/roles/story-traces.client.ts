import {
  startAgentTracing,
  type AgentTracing,
} from '@offscreen/observability/agent-tracing';
import { createAttemptVocabulary } from '@offscreen/story-play/worker';
import type { StoryPlaySettings } from '../config/env.schema.js';
import type { RoleLog } from '../host/worker-host.types.js';

type TracingSettings = Pick<
  StoryPlaySettings,
  | 'OFFSCREEN_DEPLOYMENT'
  | 'AGENT_TRACING_ENDPOINT'
  | 'AGENT_TRACING_API_KEY'
  | 'writerRoutes'
>;

/** The role's tracer of ended attempts, which is apart from the process's own telemetry (WRK-54). */
export class StoryTracesClient {
  private readonly tracing: AgentTracing | undefined;

  constructor(
    config: TracingSettings,
    private readonly log: RoleLog,
    private readonly start: typeof startAgentTracing = startAgentTracing,
  ) {
    this.tracing =
      config.OFFSCREEN_DEPLOYMENT === 'development-poc'
        ? this.open(config)
        : undefined;
  }

  /** Takes the trace of an ended attempt; absent while tracing is off. */
  get record(): AgentTracing['record'] | undefined {
    const { tracing } = this;
    return (
      tracing &&
      ((record) => {
        tracing.record(record);
      })
    );
  }

  /** Sends what is queued, within the tracer's own bound. */
  async close(): Promise<void> {
    await this.tracing?.shutdown();
  }

  /** Without a tracer, one record says why (WRK-112). */
  private open({
    AGENT_TRACING_ENDPOINT: endpoint,
    AGENT_TRACING_API_KEY: apiKey,
    writerRoutes,
  }: TracingSettings): AgentTracing | undefined {
    if (!endpoint && !apiKey) {
      this.log('agent_tracing_off');
      return undefined;
    }
    try {
      return this.start({
        endpoint,
        apiKey,
        serviceName: 'game-worker',
        projectName: 'storyhand-development',
        vocabulary: createAttemptVocabulary(writerRoutes),
        onDiagnostic: this.log,
      });
    } catch {
      this.log('agent_tracing_start_failed');
      return undefined;
    }
  }
}
