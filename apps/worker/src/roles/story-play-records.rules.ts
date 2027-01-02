// What the Story Play role lets into the process's records and its exported traces.

/** One for each connection of the role and each word of a report (WRK-89). */
const REDIS_RECORDS = ['commands', 'previews'].flatMap((connection) =>
  ['unreachable', 'rejected', 'silent', 'lost', 'restored'].map(
    (report) => `redis ${connection} connection ${report}`,
  ),
);

/** The role's own messages that are logged as written (WRK-36). News, not trouble, are a return and tracing that is off. */
export const STORY_PLAY_MESSAGES: ReadonlyMap<string, 'info' | 'error'> =
  new Map(
    [
      'database connection error',
      ...REDIS_RECORDS,
      'agent_tracing_off',
      'agent_tracing_config_invalid',
      'agent_tracing_span_rejected',
      'agent_tracing_shutdown_failed',
      'agent_tracing_start_failed',
    ].map((message) => [
      message,
      message.endsWith(' restored') || message === 'agent_tracing_off'
        ? 'info'
        : 'error',
    ]),
  );

/** The content-free scopes that the role's packages declare (WRK-78). */
export const STORY_PLAY_TRACE_SCOPES: readonly string[] = [
  'offscreen.story-play',
  'offscreen.model-execution',
];

export function attemptEndLevel(outcome: string): 'info' | 'warn' {
  return outcome === 'published' ? 'info' : 'warn';
}
