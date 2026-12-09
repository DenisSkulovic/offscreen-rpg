export interface FundingOperator {
  execute(command: Record<string, unknown>): Promise<{ status: string }>;
  query(
    text: string,
    params?: unknown[],
  ): Promise<{ rowCount: number | null; rows: Array<Record<string, any>> }>;
  operatorId: string;
  reason: string;
}
export interface ScriptedRoute {
  issuer: string;
  billingNamespace: string;
  routeId: string;
  routeVersion: string;
  providerId: string;
  modelId: string;
}
export function ensureScriptedGameplayLane(
  operator: FundingOperator,
  route: ScriptedRoute,
): Promise<{ laneId: string; created: boolean }>;
export function createSponsoredAccount(
  operator: Omit<FundingOperator, 'query'>,
  account: { accountId: string; userId: string; laneId: string },
): Promise<void>;
