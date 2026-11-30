import {
  playerSearchPageV1Schema,
  playerSummaryEnvelopeV1Schema,
  campaignMetadataPageV1Schema,
  redactedOperationPageV1Schema,
  redactedOperationEnvelopeV1Schema,
  usageStatusEnvelopeV1Schema,
  adminStaffAccessV1Schema,
  adminAuditPageV1Schema,
  caseSummaryPageV1Schema,
  caseSummaryV1Schema,
  supportSituationV1Schema,
  type SupportSituationV1,
  type AdminStaffAccessV1,
  type AdminAuditPageV1,
  type CaseCreateRequestV1,
  type CaseSummaryPageV1,
  type CaseSummaryV1,
  type PlayerSearchPageV1,
  type PlayerSummaryEnvelopeV1,
  type CampaignMetadataPageV1,
  type RedactedOperationPageV1,
  type RedactedOperationEnvelopeV1,
  type UsageStatusEnvelopeV1,
} from '@offscreen/admin-interface/admin';
import { webFetch } from '@/src/shared/api/web-transport';
import type { OwnerCapture } from '@/src/shared/api/web-owner';

async function readJson(response: Response): Promise<unknown> {
  return response.json();
}

/**
 * Staff reads/writes go only through the guarded transport with a capture of the
 * staff owner taken by the caller before the request. Staff enter/exit are owner
 * lifecycle transitions (see enter/exit components), never ordinary requests.
 */
function getInit(signal?: AbortSignal): { signal?: AbortSignal } {
  return signal ? { signal } : {};
}

export async function searchAdminPlayers(
  capture: OwnerCapture,
  ref: string,
  signal?: AbortSignal,
): Promise<PlayerSearchPageV1> {
  const response = await webFetch(capture, `/admin/players?ref=${encodeURIComponent(ref)}&limit=1`, getInit(signal));
  if (response.status === 401 || response.status === 403) {
    throw new Error('staff_session_required');
  }
  if (!response.ok) {
    throw new Error(`search_failed_${response.status}`);
  }
  return playerSearchPageV1Schema.parse(await readJson(response));
}

export async function readAdminPlayerSummary(
  capture: OwnerCapture,
  playerId: string,
  signal?: AbortSignal,
): Promise<PlayerSummaryEnvelopeV1> {
  const response = await webFetch(capture, `/admin/players/${encodeURIComponent(playerId)}`, getInit(signal));
  if (response.status === 404) {
    throw new Error('not_found');
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('staff_session_required');
  }
  if (!response.ok) {
    throw new Error(`summary_failed_${response.status}`);
  }
  return playerSummaryEnvelopeV1Schema.parse(await readJson(response));
}

export async function listAdminPlayerCampaigns(
  capture: OwnerCapture,
  playerId: string,
  signal?: AbortSignal,
): Promise<CampaignMetadataPageV1> {
  const response = await webFetch(capture, `/admin/players/${encodeURIComponent(playerId)}/campaigns`, getInit(signal));
  if (response.status === 401 || response.status === 403) {
    throw new Error('staff_session_required');
  }
  if (!response.ok) {
    throw new Error(`campaigns_failed_${response.status}`);
  }
  return campaignMetadataPageV1Schema.parse(await readJson(response));
}

export async function listAdminCampaignOperations(
  capture: OwnerCapture,
  campaignId: string,
  signal?: AbortSignal,
): Promise<RedactedOperationPageV1> {
  const response = await webFetch(capture, `/admin/campaigns/${encodeURIComponent(campaignId)}/operations`, getInit(signal));
  if (response.status === 404) {
    throw new Error('not_found');
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('staff_session_required');
  }
  if (!response.ok) {
    throw new Error(`operations_failed_${response.status}`);
  }
  return redactedOperationPageV1Schema.parse(await readJson(response));
}

export async function readAdminOperation(
  capture: OwnerCapture,
  operationId: string,
  signal?: AbortSignal,
): Promise<RedactedOperationEnvelopeV1> {
  const response = await webFetch(capture, `/admin/operations/${encodeURIComponent(operationId)}`, getInit(signal));
  if (response.status === 404) {
    throw new Error('not_found');
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('staff_session_required');
  }
  if (!response.ok) {
    throw new Error(`operation_failed_${response.status}`);
  }
  return redactedOperationEnvelopeV1Schema.parse(await readJson(response));
}

export async function readAdminUsageStatus(
  capture: OwnerCapture,
  accountRef: string,
  signal?: AbortSignal,
): Promise<UsageStatusEnvelopeV1> {
  const response = await webFetch(capture, `/admin/usage/status?accountRef=${encodeURIComponent(accountRef)}`, getInit(signal));
  if (response.status === 404) {
    throw new Error('not_found');
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('staff_session_required');
  }
  if (!response.ok) {
    throw new Error(`usage_failed_${response.status}`);
  }
  return usageStatusEnvelopeV1Schema.parse(await readJson(response));
}

export async function readAdminStaffAccess(
  capture: OwnerCapture,
  staffId: string,
  signal?: AbortSignal,
): Promise<AdminStaffAccessV1> {
  const response = await webFetch(capture, `/admin/staff/${encodeURIComponent(staffId)}/access`, getInit(signal));
  if (response.status === 401 || response.status === 403) {
    throw new Error('staff_session_required');
  }
  if (!response.ok) {
    throw new Error(`access_failed_${response.status}`);
  }
  return adminStaffAccessV1Schema.parse(await readJson(response));
}

export async function listAdminAuditEvents(
  capture: OwnerCapture,
  signal?: AbortSignal,
): Promise<AdminAuditPageV1> {
  const response = await webFetch(capture, `/admin/audit`, getInit(signal));
  if (response.status === 401 || response.status === 403) {
    throw new Error('staff_session_required');
  }
  if (!response.ok) {
    throw new Error(`audit_failed_${response.status}`);
  }
  return adminAuditPageV1Schema.parse(await readJson(response));
}

export async function listAdminCases(
  capture: OwnerCapture,
  signal?: AbortSignal,
): Promise<CaseSummaryPageV1> {
  const response = await webFetch(capture, `/admin/cases`, getInit(signal));
  if (response.status === 401 || response.status === 403) {
    throw new Error('staff_session_required');
  }
  if (!response.ok) {
    throw new Error(`cases_failed_${response.status}`);
  }
  return caseSummaryPageV1Schema.parse(await readJson(response));
}

const SITUATION_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * OBS07: case-scoped S1 Support Situation. Both ids must be UUIDs (no free
 * entry). Every server denial is a privacy 404 → one non-enumerating error.
 */
export async function readAdminCaseSituation(
  capture: OwnerCapture,
  caseId: string,
  campaignId: string,
  signal?: AbortSignal,
): Promise<SupportSituationV1> {
  if (!SITUATION_UUID.test(caseId) || !SITUATION_UUID.test(campaignId)) {
    throw new Error('situation_not_available');
  }
  const response = await webFetch(capture, `/admin/cases/${caseId}/campaigns/${campaignId}/situation`, getInit(signal));
  if (response.status === 401) {
    throw new Error('staff_session_required');
  }
  if (response.status === 403 || response.status === 404) {
    throw new Error('situation_not_available');
  }
  if (!response.ok) {
    throw new Error(`situation_failed_${response.status}`);
  }
  const parsed = supportSituationV1Schema.parse(await readJson(response));
  // Never trust a response for a different pair than the one requested.
  if (parsed.caseId !== caseId || parsed.campaignId !== campaignId) {
    throw new Error('situation_not_available');
  }
  return parsed;
}

export async function createAdminCase(
  capture: OwnerCapture,
  body: CaseCreateRequestV1,
): Promise<CaseSummaryV1> {
  const response = await webFetch(capture, `/admin/cases`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (response.status === 404) {
    throw new Error('not_found');
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('staff_session_required');
  }
  if (!response.ok) {
    throw new Error(`case_create_failed_${response.status}`);
  }
  return caseSummaryV1Schema.parse(await readJson(response));
}
