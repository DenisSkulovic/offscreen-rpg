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
  | {
      readonly routeId: 'opening' | 'decision';
      readonly status: 200 | 202;
      readonly dto: OperationReceiptV1;
    }
  | {
      readonly routeId: 'operation';
      readonly status: 200;
      readonly dto: OperationReceiptV1;
    }
  | {
      readonly routeId: 'current';
      readonly status: 200;
      readonly dto: CurrentV1;
    }
  | {
      readonly routeId: 'history';
      readonly status: 200;
      readonly dto: HistoryV1;
    }
  | {
      readonly routeId: 'scene';
      readonly status: 200;
      readonly dto: HistoricalSceneV1;
    }
  | {
      readonly routeId: 'collection';
      readonly status: 200;
      readonly dto: CollectionV1;
    };

export type NarrativeDomainCode =
  RefusalCode | 'admission-unknown' | 'observation-unavailable';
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
export function parseNarrativeCommand(
  route: NarrativeRoute,
  value: unknown,
): CommandV1 | null {
  if (!isPut(route)) return null;
  const command =
    route.id === 'opening' ? parseOpening(value) : parseDecision(value);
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
    const expected =
      command.kind === 'opening.v1'
        ? {
            kind: 'opening' as const,
            clientOperationId: route.clientOperationId,
            sequence: 1,
          }
        : {
            kind: 'decision' as const,
            clientOperationId: route.clientOperationId,
            campaignId: command.campaignId,
            sequence: command.expectedSequence + 1,
          };
    if (compareReceipt(null, dto, expected) !== 'accepted') return null;
    const status =
      dto.state === 'preparing' ||
      dto.state === 'admitted' ||
      dto.state === 'running'
        ? 202
        : 200;
    return { routeId: route.id, status, dto };
  }
  if (command !== null) return null;
  switch (route.id) {
    case 'operation': {
      const dto = parseReceipt(value);
      if (dto === null || dto.clientOperationId !== route.clientOperationId)
        return null;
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
      if (
        dto === null ||
        dto.campaignId !== route.campaignId ||
        dto.items.length > limit ||
        (dto.nextBefore !== null && dto.items.length !== limit)
      )
        return null;
      const before = route.beforeSequence;
      if (
        before !== undefined &&
        dto.items.some((item) => item.sequence >= before)
      )
        return null;
      return { routeId: 'history', status: 200, dto };
    }
    case 'scene': {
      const dto = parseHistoricalScene(value);
      if (
        dto === null ||
        dto.campaignId !== route.campaignId ||
        dto.scene.sequence !== route.sequence
      )
        return null;
      return { routeId: 'scene', status: 200, dto };
    }
    case 'collection': {
      const dto = parseCollection(value);
      const limit = route.limit ?? 20;
      if (
        dto === null ||
        dto.items.length > limit ||
        (dto.next !== null && dto.items.length !== limit)
      )
        return null;
      const seen = new Set<string>();
      const cursor = route.cursor;
      for (const item of dto.items) {
        const key = item.openingReceipt.clientOperationId;
        if (seen.has(key)) return null;
        seen.add(key);
        if (
          cursor !== undefined &&
          !(
            item.createdAt < cursor.createdAt ||
            (item.createdAt === cursor.createdAt &&
              key < cursor.clientOperationId)
          )
        )
          return null;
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

function domainRefusal(
  route: NarrativeRoute,
  code: unknown,
): NarrativeDomainRefusal | null {
  switch (code) {
    case 'invalid-command':
      return { status: 400, body: { code } };
    case 'not-found':
      return { status: 404, body: { code } };
    case 'key-conflict':
    case 'stale-choice':
    case 'not-eligible':
    case 'capacity':
      return isPut(route) ? { status: 409, body: { code } } : null;
    case 'admission-unknown':
      return isPut(route) ? { status: 503, body: { code } } : null;
    case 'observation-unavailable':
      return !isPut(route) ? { status: 503, body: { code } } : null;
    default:
      return null;
  }
}

/** Only the caller with a typed D04 result may use this to emit a domain refusal. */
export function projectNarrativeDomainRefusal(
  route: NarrativeRoute,
  code: NarrativeDomainCode,
): NarrativeDomainRefusal | null {
  return domainRefusal(route, code);
}

/** Exact decoded {code} envelope. Marker/owner headers and raw 1024-byte cap are caller gates. */
export function parseNarrativeDomainRefusal(
  route: NarrativeRoute,
  status: number,
  value: unknown,
): NarrativeDomainRefusal | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return null;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return null;
  if (
    Object.getOwnPropertyNames(value).length !== 1 ||
    Object.getOwnPropertySymbols(value).length !== 0
  )
    return null;
  const desc = Object.getOwnPropertyDescriptor(value, 'code');
  if (desc === undefined || !desc.enumerable || !('value' in desc)) return null;
  const result = domainRefusal(route, desc.value);
  return result !== null && result.status === status ? result : null;
}
