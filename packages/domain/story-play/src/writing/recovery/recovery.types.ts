/** SP-199: how often a pass runs, how many rows it takes and when it must have ended. */
export interface RecoveryLimits {
  readonly intervalMs: number;
  readonly rows: number;
  readonly runTimeoutMs: number;
}

/** Other left work that the recovery pass runs beside the attempts (SP-221). */
export type UpkeepTask = (
  limits: { readonly rows: number },
  signal: AbortSignal,
) => Promise<void>;
