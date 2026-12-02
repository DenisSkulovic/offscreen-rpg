# D07-E1-04 | source map and decided implementation

Baseline `3bde9c45188f06a5c2b545a94b8e8000c459df02`. Read [HTTP E1 selected route/status contract](../../../../../../docs/technical/platform/http-api-and-client-contracts.md#narrative-application-edge-e1-d07d09) and [D04 player seam](../../../../../../packages/domain/campaign-authority/PLAYER-SEAM.md). [Archived 02 proof](https://github.com/DenisSkulovic/offscreen-rpg/blob/3bde9c45188f06a5c2b545a94b8e8000c459df02/work/changes/archive/2026-12/other/2026-12-02--d07-e1-02-closed-routes/PROOF.md#recorded-results-2026-12-02) binds actual portable source and compiled artifacts. Actual `src/narrative-routes.ts` blob `99462e15c01613f1d0c8ca100901434a1ea278bd` exports `NarrativeRoute`, `NarrativeRouteDescriptor`, `parseNarrativeTarget`, `buildNarrativeTarget`; `src/narrative-wire.ts` blob `040b06ddbde8f97dd1d63e7165948b015b198283` owns complete bounded compact bytes. Actual canonical D04 source: `src/narrative-campaign/commands.ts` `a9b7ff56d09c4fa8431a715c6f9c0d3d7480ce87`, `receipts.ts` `13f5252d5317f6b8ba07243d09f654bf2d117ef5`, `scene.ts` `177086ccee6ca415c82adc9d097b9556a38d99c4`, `identity.ts` `367e5d4b6c5949014ae3fca6e5b5c4c92b68dac3`, `index.ts` `52c143da29a20a40a1f68a11fe4628d0c6e9a881`. D07 manifest `2396dd8bf5f688e1d4686d2fe17593e69d6e488b`; existing test `test/story-launch-canonical.test.ts`, TypeScript config and graph proof conventions retained. New destinations absent at baseline. Import only the canonical local public barrel and route type. No D04 private server/SQL package; no graph exception, dependency, lockfile, app or existing DTO edits.

## Selected caller and data boundary

The caller captures a validated canonical route from 02 and keeps it unchanged through dispatch, actual receive/response and comparison. Host first runs 01 decoder on complete bytes (GET body is empty), then `parseNarrativeCommand` for PUT; browser validates and captures the returned detached command before sending; raw descriptor, credentials, actual actor and deadline are not command fields. Malformed path/body mismatch does not invoke. For a PUT reply both sides pass the exact captured validated original command, never form state or latest scene. D04 typed success/recorded result alone supplies a candidate success payload to the host. Client uses actual marked success status and exact initiating owner header (future host/browser adapter gate), then `parseNarrativeSuccess`. `projectNarrativeSuccess` never calls D04 and validates the detached public projection, not raw private rows. GET operation validates the key only; known kind/campaign/sequence and prior receipt comparisons remain mandatory at consuming owner using D04 `compareReceipt`; GET never establishes request equality. Historical scene selected metadata ID/parent/title and view selection remain with client resource authority. No promotion into current from history/receipt, no fake capability. Transport checks malformed and crossed data before publishing any projection.

History/collection limit defaults to 20; non-null next requires a full page because canonical owner uses limit+1 without postfilter/truncation. Do not demand a full page when next=null; empty associated history and empty collection are valid. History before is exclusive and all item sequences must be below it; D04 checks contiguous descending metadata and cursor shape. Collection cursor order is canonical ASCII UTC milliseconds then canonical UUIDv4; each returned tuple must be strictly below requested cursor, duplicate opening keys within one page refuse. D04 owns internal DTO validity, ordering and exact next cursor; cross-page dedup and old observation handling stay downstream. No speculative snapshot guarantee.

Domain errors: only typed `refused`/`unknown` submission or typed read not-visible/unavailable can be projected by future host. GET malformed typed input may map invalid-command; 409 domain codes are PUT-only, admission-unknown is PUT-only and observation-unavailable GET-only. The pure helper does not grant authorization or prove the origin of a decoded refusal. Actual adapter must verify the exact D08 marker/header policy and error cap 1024 before mapping. `web_owner_changed`, `web_rate_limited`, etc. are a different host family; never accepted here. No fabricated receipt or absence claim. Caller maps all unexpected projection/parser rejection to protocol/unavailable without exposing raw errors. All inputs ordinary decoded data or trusted typed captures, not hostile JS proxies. Host serializes returned DTO/body once with actual route or error cap; wire decoder and 03 reader own framing and actual cleanup, not this module. Actual browser/SSR/HTTP, legal extrema, and proof before activation remain required.

## Exact implementation target

Create `packages/story-interface/src/narrative-dto.ts` from the following decided source (mechanical formatting only permitted). No other semantic decisions delegated. Add `"./narrative-dto": {"types":"./dist/src/narrative-dto.d.ts","default":"./dist/src/narrative-dto.js"}` to existing manifest exports, preserve all keys including narrative-wire, narrative-campaign and narrative-routes. No dependencies.

```ts
import {
  compareReceipt,
  parseCollection,
  parseCurrent,
  parseDecision,
  parseHistoricalScene,
  parseHistory,
  parseOpening,
  parseReceipt,
  type CollectionV1,
  type CommandV1,
  type CurrentV1,
  type HistoricalSceneV1,
  type HistoryV1,
  type OperationReceiptV1,
  type RefusalCode,
} from './narrative-campaign/index.js';
import type { NarrativeRoute } from './narrative-routes.js';

// Inputs are the exact captured canonical route and ordinary decoded data.
// This module owns correlation only, not framing, headers, authorization or effects.
export type NarrativeSuccess =
  | { readonly routeId: 'opening' | 'decision'; readonly status: 200 | 202; readonly dto: OperationReceiptV1 }
  | { readonly routeId: 'operation'; readonly status: 200; readonly dto: OperationReceiptV1 }
  | { readonly routeId: 'current'; readonly status: 200; readonly dto: CurrentV1 }
  | { readonly routeId: 'history'; readonly status: 200; readonly dto: HistoryV1 }
  | { readonly routeId: 'scene'; readonly status: 200; readonly dto: HistoricalSceneV1 }
  | { readonly routeId: 'collection'; readonly status: 200; readonly dto: CollectionV1 };

export type NarrativeDomainCode = RefusalCode | 'admission-unknown' | 'observation-unavailable';
export type NarrativeDomainRefusal = Readonly<{
  status: 400 | 404 | 409 | 503;
  body: Readonly<{ code: NarrativeDomainCode }>;
}>;

type PutRoute = Extract<NarrativeRoute, { id: 'opening' | 'decision' }>;

function isPut(route: NarrativeRoute): route is PutRoute {
  return route.id === 'opening' || route.id === 'decision';
}

function matchesCommand(route: PutRoute, command: CommandV1): boolean {
  if (route.clientOperationId !== command.clientOperationId) return false;
  return route.id === 'opening'
    ? command.kind === 'opening.v1'
    : command.kind === 'decision.v1' && command.campaignId === route.campaignId;
}

/** A valid PUT command requires both the D04 DTO and the exact admitted path. */
export function parseNarrativeCommand(route: NarrativeRoute, value: unknown): CommandV1 | null {
  if (!isPut(route)) return null;
  const command = route.id === 'opening' ? parseOpening(value) : parseDecision(value);
  return command !== null && matchesCommand(route, command) ? command : null;
}

/**
 * For PUT pass the exact previously validated, detached original command; for GET
 * pass no command. Server calls only with an actual typed domain success payload.
 * Client calls parseNarrativeSuccess with the actual HTTP status. No prior receipt
 * or cross-observation state lives here; known GET expectations use compareReceipt
 * at the consuming owner before any observation is installed.
 */
export function projectNarrativeSuccess(
  route: NarrativeRoute,
  value: unknown,
  command: CommandV1 | null = null,
): NarrativeSuccess | null {
  if (isPut(route)) {
    if (command === null || !matchesCommand(route, command)) return null;
    const dto = parseReceipt(value);
    if (dto === null) return null;
    const expected = command.kind === 'opening.v1'
      ? { kind: 'opening' as const, clientOperationId: route.clientOperationId, sequence: 1 }
      : { kind: 'decision' as const, clientOperationId: route.clientOperationId,
          campaignId: command.campaignId, sequence: command.expectedSequence + 1 };
    if (compareReceipt(null, dto, expected) !== 'accepted') return null;
    const status = dto.state === 'preparing' || dto.state === 'admitted' || dto.state === 'running'
      ? 202 : 200;
    return { routeId: route.id, status, dto };
  }
  if (command !== null) return null;
  switch (route.id) {
    case 'operation': {
      const dto = parseReceipt(value);
      if (dto === null || dto.clientOperationId !== route.clientOperationId) return null;
      return { routeId: 'operation', status: 200, dto };
    }
    case 'current': {
      const dto = parseCurrent(value);
      if (dto === null || dto.campaignId !== route.campaignId) return null;
      return { routeId: 'current', status: 200, dto };
    }
    case 'history': {
      const dto = parseHistory(value);
      const limit = route.limit ?? 20;
      if (dto === null || dto.campaignId !== route.campaignId || dto.items.length > limit ||
          (dto.nextBefore !== null && dto.items.length !== limit)) return null;
      const before = route.beforeSequence;
      if (before !== undefined && dto.items.some((item) => item.sequence >= before)) return null;
      return { routeId: 'history', status: 200, dto };
    }
    case 'scene': {
      const dto = parseHistoricalScene(value);
      if (dto === null || dto.campaignId !== route.campaignId || dto.scene.sequence !== route.sequence) return null;
      return { routeId: 'scene', status: 200, dto };
    }
    case 'collection': {
      const dto = parseCollection(value);
      const limit = route.limit ?? 20;
      if (dto === null || dto.items.length > limit || (dto.next !== null && dto.items.length !== limit)) return null;
      const seen = new Set<string>();
      const cursor = route.cursor;
      for (const item of dto.items) {
        const key = item.openingReceipt.clientOperationId;
        if (seen.has(key)) return null;
        seen.add(key);
        if (cursor !== undefined && !(item.createdAt < cursor.createdAt ||
            (item.createdAt === cursor.createdAt && key < cursor.clientOperationId))) return null;
      }
      return { routeId: 'collection', status: 200, dto };
    }
    default:
      return null;
  }
}

/** HTTP status is part of the proof of a correlated success, not an independent success signal. */
export function parseNarrativeSuccess(
  route: NarrativeRoute,
  status: number,
  value: unknown,
  command: CommandV1 | null = null,
): NarrativeSuccess | null {
  if (status !== 200 && status !== 202) return null;
  const result = projectNarrativeSuccess(route, value, command);
  return result !== null && result.status === status ? result : null;
}

function domainRefusal(route: NarrativeRoute, code: unknown): NarrativeDomainRefusal | null {
  switch (code) {
    case 'invalid-command': return { status: 400, body: { code } };
    case 'not-found': return { status: 404, body: { code } };
    case 'key-conflict':
    case 'stale-choice':
    case 'not-eligible':
    case 'capacity': return isPut(route) ? { status: 409, body: { code } } : null;
    case 'admission-unknown': return isPut(route) ? { status: 503, body: { code } } : null;
    case 'observation-unavailable': return !isPut(route) ? { status: 503, body: { code } } : null;
    default: return null;
  }
}

/** Only the caller with a typed D04 result may use this to emit a domain refusal. */
export function projectNarrativeDomainRefusal(route: NarrativeRoute, code: NarrativeDomainCode): NarrativeDomainRefusal | null {
  return domainRefusal(route, code);
}

/** Exact decoded {code} envelope. Marker/owner headers and raw 1024-byte cap are caller gates. */
export function parseNarrativeDomainRefusal(route: NarrativeRoute, status: number, value: unknown): NarrativeDomainRefusal | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return null;
  if (Object.getOwnPropertyNames(value).length !== 1 || Object.getOwnPropertySymbols(value).length !== 0) return null;
  const desc = Object.getOwnPropertyDescriptor(value, 'code');
  if (desc === undefined || !desc.enumerable || !('value' in desc)) return null;
  const result = domainRefusal(route, desc.value);
  return result !== null && result.status === status ? result : null;
}
```

Tests use actual compiled local imports. Source inspection and TypeScript syntax transpile of the proposed snippet performed by planner; no typecheck/build/runtime claim on the repository or selected installed dependencies. Full source and focused proof assigned to T01. Existing package leaf remains SQL-free. New code consumes the actual D04 validators, not copies or aliases.
