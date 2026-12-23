/** The latest recorded change of one freeze, of an account or of the platform. */
export interface FreezeState {
  readonly frozen: boolean;
  readonly version: number;
  readonly operatorId: string;
  readonly reason: string;
  readonly changedAt: string;
}
