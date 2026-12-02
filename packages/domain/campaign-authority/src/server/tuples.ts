import { isInt31, isOwnerId, isScalarString, isSequence, isSha256, isUuidV4, utf8Length } from '@offscreen/campaign-contracts/narrative-campaign';
import type { Sha256, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import type { Parser } from './codec.js';

// Strict fixed tuples (PHYSICAL §4, FIXTURE §2, CUSTODY §4.2-4.4). Pure syntax: every tag exact, element
// counts exact, nullable positions explicit, cross-field checks local to one tuple. Semantic owner/row
// equality is checked under locks elsewhere. Each parser returns a fresh value or null; never throws.

const BAD = Symbol('refused');
const bad = (): never => {
  throw BAD;
};
const must = (ok: boolean): void => {
  if (!ok) bad();
};

const KIB = 1024;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function def<T>(read: (v: unknown) => T, maxBytes?: number): Parser<T> {
  return (value: unknown): T | null => {
    try {
      const out = read(value);
      if (maxBytes !== undefined && Buffer.byteLength(JSON.stringify(out), 'utf8') > maxBytes) return null;
      return out;
    } catch (error) {
      if (error === BAD) return null;
      throw error;
    }
  };
}

// ---- primitive readers (throw BAD) ----
function tup(v: unknown, n: number): unknown[] {
  if (!Array.isArray(v) || v.length !== n) return bad();
  return v as unknown[];
}
function uuid(v: unknown): UUID {
  return isUuidV4(v) ? v : bad();
}
function sha(v: unknown): Sha256 {
  return isSha256(v) ? v : bad();
}
function lit<S extends string>(v: unknown, s: S): S {
  return v === s ? s : bad();
}
function oneOf<S extends string>(v: unknown, set: readonly S[]): S {
  return typeof v === 'string' && (set as readonly string[]).includes(v) ? (v as S) : bad();
}
function posInt(v: unknown): number {
  return isInt31(v) && v >= 1 ? v : bad();
}
function epochMs(v: unknown): number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && !Object.is(v, -0) ? v : bad();
}
function scalars(s: string): number {
  let n = 0;
  for (const _ of s) n += 1;
  return n;
}
function text(v: unknown, minScalars: number, maxScalars: number, maxBytes: number, allowNul: boolean): string {
  if (!isScalarString(v)) return bad();
  const n = scalars(v);
  must(n >= minScalars && n <= maxScalars && utf8Length(v) <= maxBytes);
  must(allowNul || !v.includes('\0'));
  return v;
}
const word = (v: unknown, maxBytes = 128): string => text(v, 1, maxBytes, maxBytes, false);
function nul<T>(v: unknown, read: (x: unknown) => T): T | null {
  return v === null ? null : read(v);
}
function bool(v: unknown): boolean {
  return typeof v === 'boolean' ? v : bad();
}
function list<T>(v: unknown, min: number, max: number, read: (x: unknown) => T): T[] {
  if (!Array.isArray(v) || v.length < min || v.length > max) return bad();
  return (v as unknown[]).map((x) => read(x));
}
// Bounded plain JSON data for slots the specification names but does not shape (see receipt gaps).
function json(v: unknown, depth = 0): unknown {
  must(depth <= 6);
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) && !Object.is(v, -0) ? v : bad();
  if (typeof v === 'string') return isScalarString(v) ? v : bad();
  if (Array.isArray(v)) return list(v, 0, 64, (x) => json(x, depth + 1));
  return bad();
}

// ---- PHYSICAL §4 ----
export type Scope = readonly [ownerId: string, campaignId: UUID, operationId: UUID, missionId: UUID];
export type F = readonly [id: UUID, sha: Sha256];
export type D = readonly [scopeId: UUID, documentId: UUID, revisionId: Sha256, generation: number];
export type R = readonly [libraryId: UUID, rootId: UUID, rootDigest: Sha256, tag: 'library.root.v1'];
export type V = readonly [R, F];
export type GEntry = readonly [attachmentId: UUID, releaseId: UUID, releaseEpoch: number, grantId: UUID, grantEpoch: number];
export type G = readonly GEntry[];
export type Choice = readonly [choiceId: UUID, localKey: string, label: string, intent: string, description: string | null];
export type Base =
  | readonly ['opening', 0]
  | readonly ['decision', sequence: number, sceneId: UUID, offerId: UUID, choiceId: UUID, D, Choice];
export type Capture = readonly [
  tag: 'narrative.capture.v1',
  Scope,
  reservedSceneId: UUID,
  requestSha: Sha256,
  setupSha: Sha256,
  permissionEpoch: number,
  V,
  G,
  Base,
];

const rScope = (v: unknown): Scope => {
  const t = tup(v, 4);
  if (!isOwnerId(t[0])) return bad();
  return [t[0], uuid(t[1]), uuid(t[2]), uuid(t[3])];
};
const rF = (v: unknown): F => {
  const t = tup(v, 2);
  return [uuid(t[0]), sha(t[1])];
};
const rD = (v: unknown): D => {
  const t = tup(v, 4);
  return [uuid(t[0]), uuid(t[1]), sha(t[2]), posInt(t[3])];
};
const rR = (v: unknown): R => {
  const t = tup(v, 4);
  return [uuid(t[0]), uuid(t[1]), sha(t[2]), lit(t[3], 'library.root.v1')];
};
const rV = (v: unknown): V => {
  const t = tup(v, 2);
  return [rR(t[0]), rF(t[1])];
};
const rGEntry = (v: unknown): GEntry => {
  const t = tup(v, 5);
  return [uuid(t[0]), uuid(t[1]), posInt(t[2]), uuid(t[3]), posInt(t[4])];
};
const rG = (v: unknown): G => {
  const out = list(v, 0, 4, rGEntry);
  for (let i = 1; i < out.length; i += 1) must(((out[i - 1] as GEntry)[0] as string) < ((out[i] as GEntry)[0] as string));
  return out;
};
const rChoice = (v: unknown): Choice => {
  const t = tup(v, 5);
  const label = text(t[2], 1, 120, 480, false);
  must(label.trim() !== '');
  return [uuid(t[0]), word(t[1]), label, text(t[3], 1, 500, 2000, false), nul(t[4], (x) => text(x, 1, 500, 2000, false))];
};
const rBase = (v: unknown): Base => {
  if (!Array.isArray(v)) return bad();
  if (v[0] === 'opening') {
    const t = tup(v, 2);
    must(t[1] === 0);
    return ['opening', 0];
  }
  const t = tup(v, 7);
  lit(t[0], 'decision');
  must(isSequence(t[1]));
  const choice = rChoice(t[6]);
  const choiceId = uuid(t[4]);
  must(choice[0] === choiceId);
  return ['decision', t[1] as number, uuid(t[2]), uuid(t[3]), choiceId, rD(t[5]), choice];
};
const rCapture = (v: unknown): Capture => {
  const t = tup(v, 9);
  return [lit(t[0], 'narrative.capture.v1'), rScope(t[1]), uuid(t[2]), sha(t[3]), sha(t[4]), posInt(t[5]), rV(t[6]), rG(t[7]), rBase(t[8])];
};

export const parseScope: Parser<Scope> = def(rScope);
export const parseF: Parser<F> = def(rF);
export const parseD: Parser<D> = def(rD);
export const parseR: Parser<R> = def(rR);
export const parseV: Parser<V> = def(rV);
export const parseG: Parser<G> = def(rG);
export const parseBase: Parser<Base> = def(rBase);
export const parseCapture: Parser<Capture> = def(rCapture, 64 * KIB);

// ---- FIXTURE §2 ----
export type Member = readonly [R, path: string, role: string, slotId: UUID, versionId: UUID, D];
export type Source =
  | readonly ['local', Member]
  | readonly ['mounted', pointerMember: Member, catalogueF: F, sourceMember: Member, grant: GEntry];
export type SetupEntry = readonly [role: string, path: string, slotId: UUID, versionId: UUID, documentId: UUID, source: 'request-premise' | 'prepared-seed' | 'settings' | 'map-seed'];
export type Setup = readonly [
  tag: 'narrative.fixture-setup.v1',
  Scope,
  reservedSceneId: UUID,
  permissionEpoch: number,
  budgetId: UUID,
  libraryId: UUID,
  storageScopeId: UUID,
  intentId: UUID,
  genesisRootId: UUID,
  attachmentSetId: UUID,
  storyAttachmentId: UUID,
  catalogueRef: F,
  profileRef: unknown,
  policyRef: unknown,
  releasePin: unknown,
  sourceKind: string,
  selectedPreparedD: D | null,
  requestedMatrix: unknown,
  worldCeiling: unknown,
  startCeiling: unknown,
  effectiveMatrix: unknown,
  direction: string,
  G,
  entries: readonly SetupEntry[],
];
export type PlanKind = 'opening' | 'inspect-latch' | 'ask-caretaker' | 'continue';
export type FactReservation = readonly [documentId: UUID, slotId: UUID, versionId: UUID, path: 'world/fixture-latch.md'];
export type Plan = readonly [
  tag: 'narrative.fixture-plan.v1',
  Scope,
  captureSha: Sha256,
  stageId: UUID,
  PlanKind,
  Base,
  Source | null,
  FactReservation | null,
  Member | null,
];

const rMember = (v: unknown): Member => {
  const t = tup(v, 6);
  return [rR(t[0]), text(t[1], 1, 256, 256, false), word(t[2]), uuid(t[3]), uuid(t[4]), rD(t[5])];
};
const rSource = (v: unknown): Source => {
  if (!Array.isArray(v)) return bad();
  if (v[0] === 'local') {
    const t = tup(v, 2);
    return ['local', rMember(t[1])];
  }
  const t = tup(v, 5);
  lit(t[0], 'mounted');
  return ['mounted', rMember(t[1]), rF(t[2]), rMember(t[3]), rGEntry(t[4])];
};
const SOURCES = ['request-premise', 'prepared-seed', 'settings', 'map-seed'] as const;
const rSetupEntry = (v: unknown): SetupEntry => {
  const t = tup(v, 6);
  return [word(t[0]), text(t[1], 1, 256, 256, false), uuid(t[2]), uuid(t[3]), uuid(t[4]), oneOf(t[5], SOURCES)];
};
const rSetup = (v: unknown): Setup => {
  const t = tup(v, 24);
  const entries = list(t[23], 1, 4, rSetupEntry);
  must(new Set(entries.map((e) => e[1])).size === entries.length);
  return [
    lit(t[0], 'narrative.fixture-setup.v1'), rScope(t[1]), uuid(t[2]), posInt(t[3]), uuid(t[4]), uuid(t[5]), uuid(t[6]),
    uuid(t[7]), uuid(t[8]), uuid(t[9]), uuid(t[10]), rF(t[11]), json(t[12]), json(t[13]), json(t[14]), word(t[15]),
    nul(t[16], rD), json(t[17]), json(t[18]), json(t[19]), json(t[20]), text(t[21], 0, 2048, 8192, false), rG(t[22]), entries,
  ] as unknown as Setup;
};
const KINDS = ['opening', 'inspect-latch', 'ask-caretaker', 'continue'] as const;
const rPlan = (v: unknown): Plan => {
  const t = tup(v, 9);
  const kind = oneOf(t[4], KINDS);
  const base = rBase(t[5]);
  const source = nul(t[6], rSource);
  const fact = nul(t[7], (x) => {
    const r = tup(x, 4);
    return [uuid(r[0]), uuid(r[1]), uuid(r[2]), lit(r[3], 'world/fixture-latch.md')] as FactReservation;
  });
  const continuity = nul(t[8], rMember);
  must((kind === 'opening') === (base[0] === 'opening'));
  if (kind !== 'inspect-latch') must(source === null && fact === null);
  else must(source !== null);
  if (kind !== 'continue') must(continuity === null);
  return [lit(t[0], 'narrative.fixture-plan.v1'), rScope(t[1]), sha(t[2]), uuid(t[3]), kind, base, source, fact, continuity];
};

export const parseMember: Parser<Member> = def(rMember);
export const parseSource: Parser<Source> = def(rSource);
export const parseSetup: Parser<Setup> = def(rSetup, 512 * KIB);
export const parsePlan: Parser<Plan> = def(rPlan, 8 * KIB);

// ---- CUSTODY §4.2 ----
export type Stage = readonly ['narrative.fixture-stage.v1', Scope, reservedSceneId: UUID, captureSha: Sha256, V, G, stageId: UUID, planF: F];
export type Start = readonly ['narrative.fixture-start.v1', Scope, captureSha: Sha256, stageId: UUID, startId: UUID, runId: UUID, executionHostId: UUID];
export type Bind = readonly ['narrative.fixture-bind.v1', Scope, stageId: UUID, startF: F, runId: UUID, executionHostId: UUID, observationId: UUID, 'running'];
export type Invocation = readonly [
  'narrative.fixture-invoke.v1', Scope, captureSha: Sha256, stageId: UUID, runId: UUID, startF: F, invocationId: UUID,
  'inspect-fixture', planF: F, requestText: 'Read selected fixture plan', executionHostId: UUID, expectedOperationVersion: number, dispatchDeadlineEpochMs: number,
];
export type Dispatch = readonly [
  'narrative.fixture-dispatch.v1', Scope, captureSha: Sha256, stageId: UUID, runId: UUID, startF: F, invocationF: F, planF: F,
  dispatchId: UUID, executionHostId: UUID, expectedOperationVersion: number, 'Selected fixture plan observed',
];
export type Settlement = readonly [
  'narrative.fixture-settle.v1', Scope, captureSha: Sha256, stageId: UUID, runId: UUID, invocationF: F, settlementId: UUID,
  outcome: 'observed' | 'not-dispatched', dispatchF: F | null, terminalF: F | null, resultText: string | null,
];
export type BodyContent = readonly [title: string, paragraphs: readonly string[], prompt: string, choices: readonly (readonly [string, string, string, string | null])[]];
export type Fact = readonly [reservedDocId: UUID, slotId: UUID, versionId: UUID, path: string, text: string, sourceMember: Source, planF: F];
export type Body = readonly [
  'narrative.fixture-body.v1', Scope, captureSha: Sha256, V, G, stageId: UUID, fence: 0 | 1, reservedSceneId: UUID, runId: UUID,
  deliveryId: UUID, planF: F, settlementF: F | null, BodyContent, Fact | null, Member | null,
];
export type FactRef = readonly [reservedDocId: UUID, factSha: Sha256];
export type Seal = readonly ['narrative.fixture-seal.v1', Scope, stageId: UUID, fence: 0 | 1, bodyF: F, factRef: FactRef | null];
export type Result = readonly [
  'narrative.fixture-result.v1', Scope, captureSha: Sha256, stageId: UUID, fence: 0 | 1, reservedSceneId: UUID, bodyF: F, sealF: F,
  deliveryId: UUID, runId: UUID, planF: F, settlementF: F | null,
];
export type OpeningPrepared = readonly [
  'narrative.fixture-opening-prepared.v1', Scope, setupSha: Sha256, requestSha: Sha256, prepId: UUID, genesisRootId: UUID,
  entries: readonly (readonly [role: string, path: string, slotId: UUID, versionId: UUID, D])[],
];
export type Prepared = readonly [
  'narrative.fixture-prepared.v1', Scope, resultF: F, bodyF: F, sealF: F, stageId: UUID, fence: 0 | 1, V, reservedSceneId: UUID,
  newRootId: UUID, passageSlotId: UUID, passageVersionId: UUID, D, selectedFactRef: FactRef | null, planF: F,
];
export type Handle = readonly ['narrative.fixture-handle.v1', libraryId: UUID, rootId: UUID, slotId: UUID, versionId: UUID, D];
export type Adoption = readonly [
  'narrative.fixture-adoption.v1', Scope, resultF: F, preparedF: F, sceneId: UUID, V, D, Handle, planF: F, selectedFactRef: FactRef | null,
];

const rFence = (v: unknown): 0 | 1 => (v === 0 ? 0 : v === 1 ? 1 : bad());
const rFactRef = (v: unknown): FactRef => {
  const t = tup(v, 2);
  return [uuid(t[0]), sha(t[1])];
};
const rStage = (v: unknown): Stage => {
  const t = tup(v, 8);
  return [lit(t[0], 'narrative.fixture-stage.v1'), rScope(t[1]), uuid(t[2]), sha(t[3]), rV(t[4]), rG(t[5]), uuid(t[6]), rF(t[7])];
};
const rStart = (v: unknown): Start => {
  const t = tup(v, 7);
  return [lit(t[0], 'narrative.fixture-start.v1'), rScope(t[1]), sha(t[2]), uuid(t[3]), uuid(t[4]), uuid(t[5]), uuid(t[6])];
};
const rBind = (v: unknown): Bind => {
  const t = tup(v, 8);
  return [lit(t[0], 'narrative.fixture-bind.v1'), rScope(t[1]), uuid(t[2]), rF(t[3]), uuid(t[4]), uuid(t[5]), uuid(t[6]), lit(t[7], 'running')];
};
const rInvocation = (v: unknown): Invocation => {
  const t = tup(v, 13);
  return [
    lit(t[0], 'narrative.fixture-invoke.v1'), rScope(t[1]), sha(t[2]), uuid(t[3]), uuid(t[4]), rF(t[5]), uuid(t[6]),
    lit(t[7], 'inspect-fixture'), rF(t[8]), lit(t[9], 'Read selected fixture plan'), uuid(t[10]), posInt(t[11]), epochMs(t[12]),
  ];
};
const rDispatch = (v: unknown): Dispatch => {
  const t = tup(v, 12);
  return [
    lit(t[0], 'narrative.fixture-dispatch.v1'), rScope(t[1]), sha(t[2]), uuid(t[3]), uuid(t[4]), rF(t[5]), rF(t[6]), rF(t[7]),
    uuid(t[8]), uuid(t[9]), posInt(t[10]), lit(t[11], 'Selected fixture plan observed'),
  ];
};
const rSettlement = (v: unknown): Settlement => {
  const t = tup(v, 11);
  const outcome = oneOf(t[7], ['observed', 'not-dispatched'] as const);
  const dispatchF = nul(t[8], rF);
  const terminalF = nul(t[9], rF);
  const resultText = nul(t[10], (x) => lit(x, 'Selected fixture plan observed'));
  if (outcome === 'observed') must(dispatchF !== null && terminalF === null && resultText !== null);
  else must(dispatchF === null && terminalF !== null && resultText === null);
  return [lit(t[0], 'narrative.fixture-settle.v1'), rScope(t[1]), sha(t[2]), uuid(t[3]), uuid(t[4]), rF(t[5]), uuid(t[6]), outcome, dispatchF, terminalF, resultText];
};
const rBodyContent = (v: unknown): BodyContent => {
  const t = tup(v, 4);
  const title = text(t[0], 1, 160, 200, false);
  must(title === title.normalize('NFC'));
  let total = 0;
  const paragraphs = list(t[1], 1, 12, (p) => {
    const s = text(p, 1, 2 * KIB, 2 * KIB, true);
    must(s.trim() !== '');
    total += utf8Length(s);
    return s;
  });
  must(total <= 12 * KIB);
  const prompt = text(t[2], 1, 500, 2000, true);
  const choices = list(t[3], 1, 6, (c) => {
    const q = tup(c, 4);
    const label = text(q[1], 1, 120, 480, false);
    must(label.trim() !== '');
    return [word(q[0]), label, text(q[2], 1, 500, 2000, false), nul(q[3], (x) => text(x, 1, 500, 2000, false))] as const;
  });
  return [title, paragraphs, prompt, choices];
};
const rFact = (v: unknown): Fact => {
  const t = tup(v, 7);
  return [uuid(t[0]), uuid(t[1]), uuid(t[2]), lit(t[3], 'world/fixture-latch.md'), lit(t[4], 'The latch is marked with blue glass.'), rSource(t[5]), rF(t[6])];
};
const rBody = (v: unknown): Body => {
  const t = tup(v, 15);
  const fence = rFence(t[6]);
  const settlementF = nul(t[11], rF);
  must((fence === 1) === (settlementF !== null));
  return [
    lit(t[0], 'narrative.fixture-body.v1'), rScope(t[1]), sha(t[2]), rV(t[3]), rG(t[4]), uuid(t[5]), fence, uuid(t[7]), uuid(t[8]),
    uuid(t[9]), rF(t[10]), settlementF, rBodyContent(t[12]), nul(t[13], rFact), nul(t[14], rMember),
  ];
};
const rSeal = (v: unknown): Seal => {
  const t = tup(v, 6);
  return [lit(t[0], 'narrative.fixture-seal.v1'), rScope(t[1]), uuid(t[2]), rFence(t[3]), rF(t[4]), nul(t[5], rFactRef)];
};
const rResult = (v: unknown): Result => {
  const t = tup(v, 12);
  const fence = rFence(t[4]);
  const settlementF = nul(t[11], rF);
  must((fence === 1) === (settlementF !== null));
  return [
    lit(t[0], 'narrative.fixture-result.v1'), rScope(t[1]), sha(t[2]), uuid(t[3]), fence, uuid(t[5]), rF(t[6]), rF(t[7]),
    uuid(t[8]), uuid(t[9]), rF(t[10]), settlementF,
  ];
};
const rOpeningPrepared = (v: unknown): OpeningPrepared => {
  const t = tup(v, 7);
  const entries = list(t[6], 1, 4, (e) => {
    const q = tup(e, 5);
    return [word(q[0]), text(q[1], 1, 256, 256, false), uuid(q[2]), uuid(q[3]), rD(q[4])] as const;
  });
  return [lit(t[0], 'narrative.fixture-opening-prepared.v1'), rScope(t[1]), sha(t[2]), sha(t[3]), uuid(t[4]), uuid(t[5]), entries];
};
const rPrepared = (v: unknown): Prepared => {
  const t = tup(v, 15);
  const d = rD(t[12]);
  const sceneId = uuid(t[8]);
  must(d[1] === sceneId);
  return [
    lit(t[0], 'narrative.fixture-prepared.v1'), rScope(t[1]), rF(t[2]), rF(t[3]), rF(t[4]), uuid(t[5]), rFence(t[6]), rV(t[7]), sceneId,
    uuid(t[9]), uuid(t[10]), uuid(t[11]), d, nul(t[13], rFactRef), rF(t[14]),
  ];
};
const rHandle = (v: unknown): Handle => {
  const t = tup(v, 6);
  return [lit(t[0], 'narrative.fixture-handle.v1'), uuid(t[1]), uuid(t[2]), uuid(t[3]), uuid(t[4]), rD(t[5])];
};
const rAdoption = (v: unknown): Adoption => {
  const t = tup(v, 10);
  const sceneId = uuid(t[4]);
  const d = rD(t[6]);
  const handle = rHandle(t[7]);
  must(d[1] === sceneId && same(handle[5], d));
  return [lit(t[0], 'narrative.fixture-adoption.v1'), rScope(t[1]), rF(t[2]), rF(t[3]), sceneId, rV(t[5]), d, handle, rF(t[8]), nul(t[9], rFactRef)];
};

export const parseStage: Parser<Stage> = def(rStage);
export const parseStart: Parser<Start> = def(rStart, 2 * KIB);
export const parseBind: Parser<Bind> = def(rBind, 2 * KIB);
export const parseInvocation: Parser<Invocation> = def(rInvocation, 4 * KIB);
export const parseDispatch: Parser<Dispatch> = def(rDispatch, 4 * KIB);
export const parseSettlement: Parser<Settlement> = def(rSettlement, 4 * KIB);
export const parseBody: Parser<Body> = def(rBody, 64 * KIB);
export const parseSeal: Parser<Seal> = def(rSeal, 4 * KIB);
export const parseResult: Parser<Result> = def(rResult, 4 * KIB);
export const parseOpeningPrepared: Parser<OpeningPrepared> = def(rOpeningPrepared);
export const parsePrepared: Parser<Prepared> = def(rPrepared, 8 * KIB);
export const parseHandle: Parser<Handle> = def(rHandle);
export const parseAdoption: Parser<Adoption> = def(rAdoption, 8 * KIB);

// ---- CUSTODY §4.3 ----
export const EVENT_KINDS = [
  'bound', 'completed', 'authority-revoked', 'capacity', 'deadline', 'preparation-unavailable', 'execution-unavailable',
  'publication-unavailable', 'effect-unsettled', 'custody-conflict', 'observation-unavailable', 'terminal', 'terminal-reconciled',
  'invalid-result', 'unsupported-input', 'authority-denied',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export type Event = readonly [
  'narrative.fixture-event.v1', Scope, setupOrCaptureSha: Sha256, stageId: UUID | null, eventId: UUID, EventKind, evidence: readonly unknown[],
];
export type Mark = readonly ['narrative.fixture-mark.v1', Scope, setupOrCaptureSha: Sha256, stageId: UUID | null, eventF: F, EventKind, reason: string | null];

const UNAVAILABLE_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  'preparation-unavailable': ['prepare-opening'],
  'execution-unavailable': ['reserve-start', 'bind'],
  'publication-unavailable': ['prepare-publication', 'publish'],
};
const FAILURES: Readonly<Record<string, readonly string[]>> = {
  'invalid-result': ['candidate-invalid', 'saved-binding-invalid'],
  'unsupported-input': ['unsupported-profile'],
  'authority-denied': ['denied-before-admission'],
};
function rEvidence(kind: EventKind, v: unknown): readonly unknown[] {
  if (!Array.isArray(v)) return bad();
  switch (kind) {
    case 'bound':
    case 'completed':
      return [rF(tup(v, 1)[0])];
    case 'authority-revoked': {
      if (v[0] === 'owner') {
        const t = tup(v, 6);
        const cur = [t[2], t[3], t[4], t[5]];
        const allNull = cur.every((x) => x === null);
        if (!allNull) return ['owner', posInt(t[1]), posInt(t[2]), bool(t[3]), bool(t[4]), bool(t[5])];
        return ['owner', posInt(t[1]), null, null, null, null];
      }
      const t = tup(v, 4);
      lit(t[0], 'mount');
      if (t[2] === null) {
        must(t[3] === null);
        return ['mount', rGEntry(t[1]), null, null];
      }
      return ['mount', rGEntry(t[1]), rGEntry(t[2]), bool(t[3])];
    }
    case 'capacity': {
      const t = tup(v, 4);
      const actual = epochMs(t[2]);
      const limit = epochMs(t[3]);
      must(actual > limit && !isUuidV4(t[1]));
      return [rF(t[0]), word(t[1], 64), actual, limit];
    }
    case 'deadline': {
      const t = tup(v, 4);
      const deadline = epochMs(t[2]);
      const observed = epochMs(t[3]);
      must(observed >= deadline);
      return [rF(t[0]), uuid(t[1]), deadline, observed];
    }
    case 'preparation-unavailable':
    case 'execution-unavailable':
    case 'publication-unavailable': {
      const t = tup(v, 4);
      return [rF(t[0]), oneOf(t[1], UNAVAILABLE_ACTIONS[kind] as readonly string[]), uuid(t[2]), oneOf(t[3], ['confirmed-rollback', 'denied-dispatch'] as const)];
    }
    case 'effect-unsettled': {
      const t = tup(v, 3);
      return [rF(t[0]), uuid(t[1]), oneOf(t[2], ['fault', 'terminal', 'commit-unknown'] as const)];
    }
    case 'custody-conflict': {
      const t = tup(v, 3);
      const a = rF(t[0]);
      const b = rF(t[2]);
      must(!same(a, b));
      return [a, uuid(t[1]), b];
    }
    case 'observation-unavailable': {
      const t = tup(v, 2);
      return [rF(t[0]), uuid(t[1])];
    }
    case 'terminal': {
      const t = tup(v, 5);
      return [rF(t[0]), uuid(t[1]), uuid(t[2]), uuid(t[3]), oneOf(t[4], ['stopped', 'failed'] as const)];
    }
    case 'terminal-reconciled': {
      const t = tup(v, 3);
      return [rF(t[0]), nul(t[1], rF), nul(t[2], rF)];
    }
    case 'invalid-result':
    case 'unsupported-input':
    case 'authority-denied': {
      const t = tup(v, 3);
      return [rF(t[0]), uuid(t[1]), oneOf(t[2], FAILURES[kind] as readonly string[])];
    }
  }
}
const rEvent = (v: unknown): Event => {
  const t = tup(v, 7);
  const kind = oneOf(t[5], EVENT_KINDS);
  return [lit(t[0], 'narrative.fixture-event.v1'), rScope(t[1]), sha(t[2]), nul(t[3], uuid), uuid(t[4]), kind, rEvidence(kind, t[6])];
};
const rMark = (v: unknown): Mark => {
  const t = tup(v, 7);
  return [lit(t[0], 'narrative.fixture-mark.v1'), rScope(t[1]), sha(t[2]), nul(t[3], uuid), rF(t[4]), oneOf(t[5], EVENT_KINDS), nul(t[6], (x) => word(x, 64))];
};

export const parseEvent: Parser<Event> = def(rEvent, 4 * KIB);
export const parseMark: Parser<Mark> = def(rMark, 4 * KIB);

// ---- CUSTODY §4.4 ----
export type Purpose = 'opening-admit' | 'publication';
export type Permit = readonly [
  'narrative.fixture-recovery.v1', Purpose, Scope, setupOrCaptureSha: Sha256, stageId: UUID | null, subjectF: F, permitId: UUID,
  generation: 1 | 2, hostId: UUID, expectedOperationVersion: number, expiresEpochMs: number,
];
export type Retirement = readonly [
  'narrative.fixture-retirement.v1', Purpose, Scope, setupOrCaptureSha: Sha256, stageId: UUID | null, subjectF: F, permitF: F,
  generation: 1 | 2, hostId: UUID, exitReceiptId: UUID, 'reaped',
];
const PURPOSES = ['opening-admit', 'publication'] as const;
const rGeneration = (v: unknown): 1 | 2 => (v === 1 ? 1 : v === 2 ? 2 : bad());
const rPermit = (v: unknown): Permit => {
  const t = tup(v, 11);
  const purpose = oneOf(t[1], PURPOSES);
  const stage = nul(t[4], uuid);
  must((purpose === 'publication') === (stage !== null));
  return [lit(t[0], 'narrative.fixture-recovery.v1'), purpose, rScope(t[2]), sha(t[3]), stage, rF(t[5]), uuid(t[6]), rGeneration(t[7]), uuid(t[8]), posInt(t[9]), epochMs(t[10])];
};
const rRetirement = (v: unknown): Retirement => {
  const t = tup(v, 11);
  const purpose = oneOf(t[1], PURPOSES);
  const stage = nul(t[4], uuid);
  must((purpose === 'publication') === (stage !== null));
  return [lit(t[0], 'narrative.fixture-retirement.v1'), purpose, rScope(t[2]), sha(t[3]), stage, rF(t[5]), rF(t[6]), rGeneration(t[7]), uuid(t[8]), uuid(t[9]), lit(t[10], 'reaped')];
};
export const parsePermit: Parser<Permit> = def(rPermit, 4 * KIB);
export const parseRetirement: Parser<Retirement> = def(rRetirement, 4 * KIB);
