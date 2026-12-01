/**
 * Real origin ledger (observer only; test-only). One ledger per authorized worker host.
 * Each composition registers a unique local composition id and hands composeFixture the delegate
 * returned by `register`; the delegate receives the real handler `OriginEvent`s. No proxy, no network,
 * no event is ever fabricated. Counts are keyed (compositionId, scopeId, sequence) and counted exactly once
 * on `send-start`. Evidence that cannot be trusted is INVALIDATED (reported with a reason), never read as 0.
 * Snapshots hold only scope ids, integers and fixed reason codes: no credentials, no body content.
 */
import { currentFixtureScenarioId, isFixtureDatabaseTransactionActive } from './composition.js';
import type { OriginEvent } from './composition.js';

export type OriginCounts = Readonly<{ get: number; head: number; put: number; other: number }>;
type MutableCounts = { get: number; head: number; put: number; other: number };

export type OriginInvalidReason =
  | 'duplicate-start' | 'impossible-order' | 'unexpected-scope' | 'observer-exception'
  | 'origin-under-transaction' | 'malformed-event' | 'method-mismatch' | 'unknown-composition';

export type OriginSnapshot = Readonly<{
  valid: boolean;
  /** Distinct invalidation reasons in first-seen order; empty when valid. */
  reasons: readonly string[];
  /** Totals across compositions, one entry per configured scope (zero-initialized). */
  scopes: Readonly<Record<string, OriginCounts>>;
  /** Per-composition counts (independent; use for parallel-sibling deltas). */
  compositions: Readonly<Record<string, Readonly<{ valid: boolean; scopes: Readonly<Record<string, OriginCounts>> }>>>;
  /** Per tagged scenario id counts, only for events observed with a scenario tag. */
  scenarios: Readonly<Record<string, Readonly<Record<string, OriginCounts>>>>;
}>;

type CallState = { method: OriginEvent['method']; settled: number; terminal: number };
type CompositionState = {
  id: string;
  scopes: Map<string, MutableCounts>;
  calls: Map<string, CallState>; // key `${scopeId}\u0000${sequence}`
  invalid: string[];
  retained: unknown;
};

export type BodyTerminalExpectation = Readonly<{
  compositionId: string;
  scopeId: string;
  sequence: number;
  /** A failed GET need not have a successful response body terminal. */
  requireTerminal: boolean;
  /**
   * OBSERVATION boundary only: the maximum origin start sequence observed for the operation in this scope.
   * A later origin start in the scope exceeds the cutoff. It is NOT a Library stage fence and carries no
   * Library semantics.
   */
  originSequenceCutoff: number;
}>;
export type BodyTerminalComparison = Readonly<{ ok: boolean; reason: string }>;

export type OriginLedger = {
  /** Registers a unique composition; `observe` is the delegate to give composeFixture. */
  register(): { compositionId: string; observe: (event: OriginEvent) => void };
  /** Retains the composeFixture result (observations are inspected; close is a part-2 duty). */
  retain(compositionId: string, composed: unknown): void;
  /** Every retained composition in registration order, for the close/dispose sequence. */
  retained(): readonly { compositionId: string; composed: unknown }[];
  snapshot(): OriginSnapshot;
  compareBodyTerminal(expectation: BodyTerminalExpectation): BodyTerminalComparison;
};

const zero = (): MutableCounts => ({ get: 0, head: 0, put: 0, other: 0 });
const copyCounts = (c: MutableCounts): OriginCounts => ({ get: c.get, head: c.head, put: c.put, other: c.other });
const METHODS = new Set(['GET', 'HEAD', 'PUT', 'other']);
const EVENTS = new Set(['send-start', 'send-settled', 'body-terminal']);
const bucket = (m: OriginEvent['method']): keyof MutableCounts => (m === 'GET' ? 'get' : m === 'HEAD' ? 'head' : m === 'PUT' ? 'put' : 'other');

export function createOriginLedger(config: Readonly<{ scopeIds: readonly string[] }>): OriginLedger {
  const scopeIds = [...new Set(config.scopeIds)];
  const comps = new Map<string, CompositionState>();
  const scenarios = new Map<string, Map<string, MutableCounts>>();
  const ledgerInvalid: string[] = [];
  const note = (list: string[], r: string): void => { if (!list.includes(r)) list.push(r); };
  const zeroScopes = (): Map<string, MutableCounts> => new Map(scopeIds.map((s) => [s, zero()]));

  const observeFor = (c: CompositionState) => (event: OriginEvent): void => {
    try {
      if (isFixtureDatabaseTransactionActive()) note(c.invalid, 'origin-under-transaction');
      if (event === null || typeof event !== 'object' || !EVENTS.has(event.event) || !METHODS.has(event.method)
        || !Number.isSafeInteger(event.sequence) || event.sequence < 1 || typeof event.scopeId !== 'string') {
        note(c.invalid, 'malformed-event');
        return;
      }
      const counts = c.scopes.get(event.scopeId);
      if (counts === undefined) { note(c.invalid, 'unexpected-scope'); return; }
      const key = `${event.scopeId}\u0000${event.sequence}`;
      const call = c.calls.get(key);
      if (event.event === 'send-start') {
        if (call !== undefined) { note(c.invalid, 'duplicate-start'); return; }
        c.calls.set(key, { method: event.method, settled: 0, terminal: 0 });
        counts[bucket(event.method)] += 1;
        const tag = currentFixtureScenarioId();
        if (tag !== undefined) {
          let per = scenarios.get(tag);
          if (per === undefined) { per = zeroScopes(); scenarios.set(tag, per); }
          per.get(event.scopeId)![bucket(event.method)] += 1;
        }
        return;
      }
      if (call === undefined) { note(c.invalid, 'impossible-order'); return; }
      if (call.method !== event.method) { note(c.invalid, 'method-mismatch'); return; }
      if (event.event === 'send-settled') call.settled += 1;
      else if (call.settled === 0) note(c.invalid, 'impossible-order');
      else call.terminal += 1;
    } catch {
      note(c.invalid, 'observer-exception');
    }
  };

  const reasonsOf = (c: CompositionState): string[] => {
    const out = [...c.invalid];
    const obs = (c.retained as { observations?: { observerErrors?: unknown[]; originUnderTransaction?: unknown[] } } | undefined)?.observations;
    if (obs?.observerErrors && obs.observerErrors.length > 0) note(out, 'observer-exception');
    if (obs?.originUnderTransaction && obs.originUnderTransaction.length > 0) note(out, 'origin-under-transaction');
    return out;
  };

  return {
    register() {
      const compositionId = `comp-${comps.size + 1}`;
      const c: CompositionState = { id: compositionId, scopes: zeroScopes(), calls: new Map(), invalid: [], retained: undefined };
      comps.set(compositionId, c);
      return { compositionId, observe: observeFor(c) };
    },
    retain(compositionId, composed) {
      const c = comps.get(compositionId);
      if (c === undefined) { note(ledgerInvalid, 'unknown-composition'); return; }
      c.retained = composed;
    },
    retained: () => [...comps.values()].map((c) => ({ compositionId: c.id, composed: c.retained })),
    snapshot() {
      const total = zeroScopes();
      const compositions: Record<string, { valid: boolean; scopes: Record<string, OriginCounts> }> = {};
      const reasons: string[] = [...ledgerInvalid];
      for (const c of comps.values()) {
        const r = reasonsOf(c);
        for (const x of r) note(reasons, x);
        const scopes: Record<string, OriginCounts> = {};
        for (const [sid, n] of c.scopes) {
          scopes[sid] = copyCounts(n);
          const t = total.get(sid)!;
          t.get += n.get; t.head += n.head; t.put += n.put; t.other += n.other;
        }
        compositions[c.id] = { valid: r.length === 0, scopes };
      }
      const scopes: Record<string, OriginCounts> = {};
      for (const [sid, n] of total) scopes[sid] = copyCounts(n);
      const sc: Record<string, Record<string, OriginCounts>> = {};
      for (const [tag, per] of scenarios) {
        sc[tag] = {};
        for (const [sid, n] of per) sc[tag][sid] = copyCounts(n);
      }
      return { valid: reasons.length === 0, reasons, scopes, compositions, scenarios: sc };
    },
    compareBodyTerminal(x) {
      const c = comps.get(x.compositionId);
      if (c === undefined) return { ok: false, reason: 'unknown-composition' };
      const r = reasonsOf(c);
      if (r.length > 0) return { ok: false, reason: `invalid-evidence:${r.join(',')}` };
      const call = c.calls.get(`${x.scopeId}\u0000${x.sequence}`);
      if (call === undefined) return { ok: false, reason: 'selected-get-not-started' };
      if (call.method !== 'GET') return { ok: false, reason: 'selected-call-not-get' };
      if (call.settled === 0) return { ok: false, reason: 'selected-get-not-settled' };
      if (x.requireTerminal && call.terminal === 0) return { ok: false, reason: 'selected-get-body-not-terminal' };
      for (const key of c.calls.keys()) {
        const [sid, seq] = key.split('\u0000');
        if (sid === x.scopeId && Number(seq) > x.originSequenceCutoff) return { ok: false, reason: 'origin-sequence-cutoff-exceeded' };
      }
      return { ok: true, reason: 'ok' };
    },
  };
}
