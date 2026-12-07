export interface FundingOperator {
  execute(command: Record<string, unknown>): Promise<{ status: string }>;
  operatorId: string;
  reason: string;
}
export function createLane(
  operator: FundingOperator,
  route: {
    issuer: string;
    billingNamespace: string;
    routeId: string;
    routeVersion: string;
    providerId: string;
    modelId: string;
  },
  laneId: string,
): Promise<void>;
export function createSponsoredAccount(
  operator: FundingOperator,
  account: { accountId: string; userId: string; laneId: string },
): Promise<void>;
