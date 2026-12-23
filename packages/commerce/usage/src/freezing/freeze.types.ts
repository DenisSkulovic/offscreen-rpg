export interface FreezeState {
  readonly frozen: boolean;
  readonly version: number;
  readonly operatorId: string;
  readonly reason: string;
  readonly changedAt: string;
}
