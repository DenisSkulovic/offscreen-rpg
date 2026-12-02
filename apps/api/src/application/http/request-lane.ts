/**
 * D08 E1 exact permit chain (D08-E1-03 T02).
 *
 * Realizes API-CONSTRUCTION.md section A4 (permit half). One active permit
 * owns phase, disposition, timers, listeners and the actual dependency chain.
 * A permit is released only by compare-and-clear after the actual receive
 * cleanup and the actual started lookup have settled: never on a logical
 * result, response finish, deadline or stale callback. No cancellation race is
 * used as a substitute for real settlement.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import type { D08Binding } from '../config.js';
import type {
  CollectionCursorV1,
  CollectionV1,
  CommandV1,
  CurrentV1,
  DecisionV1,
  HistoricalSceneV1,
  HistoryV1,
  OpeningV1,
  OperationReceiptV1,
} from '@offscreen/campaign-contracts/narrative-campaign';
import type { NarrativeDomainCode } from '@offscreen/campaign-contracts/narrative-dto';
import {
  decodeCompute,
  projectFixture,
  type ComputeInput,
} from '../fixtures/contract.js';
import type { D08PlayerResult } from '../identity/player.js';
import {
  beginFixtureReceive,
  beginNarrativeReceive,
  closeUnsafeMessage,
  decodeNarrativeRequest,
  productionLaneClock,
  type FixtureReceive,
  type LaneClock,
} from './receive.js';
import {
  writeFixtureReply,
  writeNarrativeHostRefusal,
  writeNarrativeReply,
  type FixtureReply,
  type NarrativeReply,
} from './response.js';
import {
  getFixtureContext,
  getNarrativeContext,
  type FixtureContext,
  type NarrativeContext,
  type FixtureRoute,
  type RefusalCode,
} from './route-policy.js';

const DEADLINE_MS = 4000;
const RECEIVE_CUTOFF_MS = 2000;
const STUCK_MS = 20000;

type Phase =
  'receiving' | 'authenticating' | 'invoking' | 'settling' | 'retired';
type Disposition = 'open' | 'ended' | 'lost';

type Permit = {
  readonly admittedAt: number;
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly ctx: FixtureContext | NarrativeContext;
  /** Present only for the selected narrative mode. */
  readonly n: NarrativeState | null;
  phase: Phase;
  disposition: Disposition;
  stuck: boolean;
  replied: boolean;
  receive: FixtureReceive | null;
  receiveComplete: boolean;
  chain: Promise<unknown> | null;
  readonly timers: Map<string, unknown>;
  readonly removers: Array<() => void>;
  readonly settled: Promise<void>;
  readonly resolveSettled: () => void;
};

type NarrativeState = {
  readonly monotonicEndMs: number;
  readonly wallEndEpochMs: number;
  readonly socket: Socket | null;
  command: CommandV1 | null;
  writing: boolean;
  invocationAttempted: boolean;
  writerFinished: boolean;
  socketClosed: boolean;
  teardownStarted: boolean;
  readonly writerSettled: Promise<void>;
  readonly resolveWriter: () => void;
  readonly socketSettled: Promise<void>;
  readonly resolveSocket: () => void;
};

type PlayerProof = Extract<D08PlayerResult, { kind: 'admitted' }>;
export type NarrativeDeadline = Readonly<{
  monotonicEndMs: number;
  wallEndEpochMs: number;
}>;
export type NarrativeInvocation = Readonly<{
  proof: PlayerProof;
  deadline: NarrativeDeadline;
  /** The trusted wrapper checks immediately before starting the real call. */
  canStart: () => boolean;
}>;
export type NarrativePortResult<T> =
  | { readonly kind: 'success'; readonly value: T }
  | { readonly kind: 'domain'; readonly code: NarrativeDomainCode }
  | { readonly kind: 'not-started' };
type UseCase<Q, T> = (
  invocation: NarrativeInvocation,
  request: Q,
) => Promise<NarrativePortResult<T>>;
export type NarrativeLanePorts = Readonly<{
  submitOpening: UseCase<OpeningV1, OperationReceiptV1>;
  submitDecision: UseCase<DecisionV1, OperationReceiptV1>;
  readOperation: UseCase<
    { readonly clientOperationId: string },
    OperationReceiptV1
  >;
  readCurrent: UseCase<{ readonly campaignId: string }, CurrentV1>;
  readHistory: UseCase<
    {
      readonly campaignId: string;
      readonly beforeSequence?: number;
      readonly limit?: number;
    },
    HistoryV1
  >;
  readScene: UseCase<
    { readonly campaignId: string; readonly sequence: number },
    HistoricalSceneV1
  >;
  listCampaigns: UseCase<
    { readonly cursor?: CollectionCursorV1; readonly limit?: number },
    CollectionV1
  >;
}>;

export type NarrativeLaneOptions = {
  readonly mode: 'narrative';
  readonly lookup: (ctx: NarrativeContext) => Promise<D08PlayerResult>;
  readonly ports: NarrativeLanePorts;
  readonly clock?: LaneClock;
  readonly wallNow?: () => number;
  readonly onStuck?: () => void;
  readonly onDrainStart?: (occupied: boolean) => void;
  readonly onDrainSettled?: () => void;
};

const ANY_TAG = /^v1\.(player|staff)\.[0-9a-f]{64}$(?![\s\S])/;
const PLAYER_TAG = /^v1\.player\.[0-9a-f]{64}$(?![\s\S])/;

export type FixtureLaneOptions = {
  readonly mode?: 'fixture';
  readonly binding: D08Binding;
  readonly lookup: (ctx: FixtureContext) => Promise<D08PlayerResult>;
  readonly clock?: LaneClock;
  readonly onStuck?: () => void;
  readonly onDrainStart?: (occupied: boolean) => void;
  readonly onDrainSettled?: () => void;
};

function swallow(): void {
  // Intentionally empty: request-scoped late errors carry no obligation.
}

/** Sinks are static and nonthrowing; a throwing sink must never alter custody. */
function emit(fn: (() => void) | undefined): void {
  if (fn === undefined) return;
  try {
    fn();
  } catch {
    // Diagnostics never change request or drain custody.
  }
}

export class FixtureLane {
  private readonly mode: 'fixture' | 'narrative';
  private readonly bindingValue: D08Binding | null;
  private readonly lookupFixture:
    ((ctx: FixtureContext) => Promise<D08PlayerResult>) | null;
  private readonly lookupNarrative:
    ((ctx: NarrativeContext) => Promise<D08PlayerResult>) | null;
  private readonly ports: NarrativeLanePorts | null;
  private readonly wallNow: () => number;
  private readonly clock: LaneClock;
  private readonly onStuck: (() => void) | undefined;
  private readonly onDrainStart: ((occupied: boolean) => void) | undefined;
  private readonly onDrainSettled: (() => void) | undefined;
  private active: Permit | null = null;
  private draining = false;
  private drainSettlement: Promise<void> = Promise.resolve();

  constructor(options: FixtureLaneOptions | NarrativeLaneOptions) {
    if (options.mode === 'narrative') {
      this.mode = 'narrative';
      this.bindingValue = null;
      this.lookupFixture = null;
      this.lookupNarrative = options.lookup;
      this.ports = Object.freeze({ ...options.ports });
    } else {
      this.mode = 'fixture';
      this.bindingValue = options.binding;
      this.lookupFixture = options.lookup;
      this.lookupNarrative = null;
      this.ports = null;
    }
    this.wallNow =
      options.mode === 'narrative' && options.wallNow !== undefined
        ? options.wallNow
        : Date.now;
    this.clock = options.clock ?? productionLaneClock;
    this.onStuck = options.onStuck;
    this.onDrainStart = options.onDrainStart;
    this.onDrainSettled = options.onDrainSettled;
  }

  snapshot(): Readonly<{
    draining: boolean;
    state: 'idle' | 'busy' | 'stuck';
  }> {
    const p = this.active;
    return {
      draining: this.draining,
      state: p === null ? 'idle' : p.stuck ? 'stuck' : 'busy',
    };
  }

  latchDrain(): void {
    if (this.draining) return;
    this.draining = true;
    const p = this.active;
    emit(
      this.onDrainStart === undefined
        ? undefined
        : () => this.onDrainStart?.(p !== null),
    );
    const base = p === null ? Promise.resolve() : p.settled;
    this.drainSettlement = base.then(() => emit(this.onDrainSettled));
    if (p !== null) this.refuseOpen(p);
  }

  drain(): Promise<void> {
    this.latchDrain();
    return this.drainSettlement;
  }

  onModuleDestroy(): void {
    this.latchDrain();
  }

  beforeApplicationShutdown(): Promise<void> {
    return this.drain();
  }

  async handle(
    route: FixtureRoute,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    try {
      const ctx = this.mode === 'fixture' ? getFixtureContext(req) : undefined;
      if (ctx === undefined || ctx.route !== route) {
        await this.refuseWithoutPermit(req, res, 'web_not_found');
        return;
      }
      if (this.draining || this.active?.stuck === true) {
        await this.refuseWithoutPermit(req, res, 'web_unavailable');
        return;
      }
      if (this.active !== null) {
        await this.refuseWithoutPermit(req, res, 'web_rate_limited');
        return;
      }
      const p = this.acquire(req, res, ctx);
      // Listeners are installed, then the receiver, before any await.
      this.install(p);
      void this.run(p);
      await p.settled;
    } catch {
      // handle never rejects into the controller.
    }
  }

  async handleNarrative(
    routeId: NarrativeContext['descriptor']['route']['id'],
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    try {
      const ctx =
        this.mode === 'narrative' ? getNarrativeContext(req) : undefined;
      if (ctx === undefined || ctx.descriptor.route.id !== routeId) {
        await this.refuseWithoutPermit(req, res, 'web_not_found');
        return;
      }
      if (this.draining || this.active?.stuck === true) {
        await this.refuseWithoutPermit(req, res, 'web_unavailable');
        return;
      }
      if (this.active !== null) {
        await this.refuseWithoutPermit(req, res, 'web_rate_limited');
        return;
      }
      const p = this.acquire(req, res, ctx);
      this.install(p);
      void this.runNarrative(p);
      await p.settled;
    } catch {
      // handleNarrative never rejects into the controller.
    }
  }

  // ---- admission -------------------------------------------------------

  private async refuseWithoutPermit(
    req: IncomingMessage,
    res: ServerResponse,
    code: RefusalCode,
  ): Promise<void> {
    // Existing safe refusal with Connection close, then bounded actual cleanup.
    if (this.mode === 'narrative') writeNarrativeHostRefusal(res, code, true);
    else writeFixtureReply(res, { code }, true);
    await closeUnsafeMessage(req, res, this.clock);
  }

  private acquire(
    req: IncomingMessage,
    res: ServerResponse,
    ctx: FixtureContext | NarrativeContext,
  ): Permit {
    let resolveSettled!: () => void;
    const settled = new Promise<void>((resolve) => {
      resolveSettled = resolve;
    });
    const admittedAt = this.clock.now();
    let n: NarrativeState | null = null;
    if ('descriptor' in ctx) {
      let resolveWriter!: () => void;
      const writerSettled = new Promise<void>((resolve) => {
        resolveWriter = resolve;
      });
      let resolveSocket!: () => void;
      const socketSettled = new Promise<void>((resolve) => {
        resolveSocket = resolve;
      });
      n = {
        monotonicEndMs: admittedAt + DEADLINE_MS,
        wallEndEpochMs: this.wallNow() + DEADLINE_MS,
        socket: req.socket ?? res.socket ?? null,
        command: null,
        writing: false,
        invocationAttempted: false,
        writerFinished: false,
        socketClosed: false,
        teardownStarted: false,
        writerSettled,
        resolveWriter,
        socketSettled,
        resolveSocket,
      };
    }
    const p: Permit = {
      admittedAt,
      req,
      res,
      ctx,
      n,
      phase: 'receiving',
      disposition: 'open',
      stuck: false,
      replied: false,
      receive: null,
      receiveComplete: false,
      chain: null,
      timers: new Map(),
      removers: [],
      settled,
      resolveSettled,
    };
    this.active = p;
    this.arm(p, 'deadline', p.admittedAt + DEADLINE_MS, () => {
      this.refuseOpen(p);
      const n = p.n;
      // Logical commitment is not custody: unfinished writer or unsafe
      // message is torn down at the original deadline.
      if (n !== null && (!n.writerFinished || !p.receiveComplete))
        this.teardown(p);
    });
    this.arm(p, 'receive', p.admittedAt + RECEIVE_CUTOFF_MS, () => {
      if (p.phase === 'receiving' && !p.receiveComplete) {
        p.receive?.stop({ kind: 'refused', code: 'web_unavailable' });
      }
    });
    this.arm(p, 'stuck', p.admittedAt + STUCK_MS, () => {
      if (p.stuck) return;
      p.stuck = true;
      emit(this.onStuck);
    });
    return p;
  }

  private install(p: Permit): void {
    const { req, res } = p;
    const socket: Socket | null | undefined = req.socket ?? res.socket;
    const live = (): boolean => this.active === p && p.phase !== 'retired';
    const lose = (): void => {
      if (live()) this.lose(p);
    };
    const onReqClose = (): void => {
      // Only an incomplete request fails; close after valid end is ordinary.
      if (live() && !req.complete) this.lose(p);
    };
    const onResFinish = (): void => {
      if (p.n !== null) {
        p.n.writerFinished = true;
        p.n.resolveWriter();
      }
      if (live() && p.disposition === 'open') p.disposition = 'ended';
    };
    const onResClose = (): void => {
      if (live() && !res.writableFinished) this.lose(p);
    };
    const onSocketClose = (): void => {
      if (p.n !== null) {
        p.n.socketClosed = true;
        p.n.resolveSocket();
        p.n.resolveWriter();
      }
      if (live() && !res.writableFinished) this.lose(p);
    };
    req.on('error', lose);
    req.on('aborted', lose);
    req.on('close', onReqClose);
    res.on('error', lose);
    res.on('finish', onResFinish);
    res.on('close', onResClose);
    if (socket) {
      socket.on('error', lose);
      socket.on('close', onSocketClose);
    }
    p.removers.push(() => {
      req.removeListener('error', lose);
      req.removeListener('aborted', lose);
      req.removeListener('close', onReqClose);
      res.removeListener('error', lose);
      res.removeListener('finish', onResFinish);
      res.removeListener('close', onResClose);
      if (socket) {
        socket.removeListener('error', lose);
        socket.removeListener('close', onSocketClose);
      }
      // Keep an error listener through cleanup and after: late errors are inert.
      req.on('error', swallow);
      res.on('error', swallow);
    });
    // Sample actual state after registration; complete+destroyed is not loss.
    if (
      req.aborted ||
      (req.destroyed && !req.complete) ||
      socket?.destroyed === true ||
      res.destroyed
    ) {
      this.lose(p);
    } else if (res.writableFinished) {
      p.disposition = 'ended';
    }
    this.sample(p);
  }

  /** Sample actual native writer/socket state into the narrative permit. */
  private sample(p: Permit): void {
    const n = p.n;
    if (n === null) return;
    if (p.res.writableFinished && !n.writerFinished) {
      n.writerFinished = true;
      n.resolveWriter();
    }
    const socket = n.socket;
    if (socket === null || socket.closed === true) {
      if (!n.socketClosed) {
        n.socketClosed = true;
        n.resolveSocket();
        n.resolveWriter();
      }
    }
  }

  /**
   * Idempotent actual teardown of the captured socket and incomplete response.
   * A destroy call is not closure: settlement waits for the real close event.
   */
  private teardown(p: Permit): void {
    const n = p.n;
    if (n === null || n.teardownStarted) return;
    n.teardownStarted = true;
    const attempt = (fn: () => void): void => {
      try {
        fn();
      } catch {
        // Already torn down; closure is awaited through the close event.
      }
    };
    attempt(() => {
      if (!p.res.destroyed) p.res.destroy();
    });
    attempt(() => {
      if (!p.req.destroyed) p.req.destroy();
    });
    attempt(() => {
      if (n.socket !== null && !n.socket.destroyed) n.socket.destroy();
    });
    this.sample(p);
  }

  // ---- timers ----------------------------------------------------------

  private arm(p: Permit, key: string, dueAt: number, fire: () => void): void {
    const tick = (): void => {
      if (this.active !== p || p.phase === 'retired') return;
      const remaining = dueAt - this.clock.now();
      if (remaining > 0) {
        // Early firing: rearm for the remaining monotonic time.
        p.timers.set(key, this.clock.set(remaining, tick));
        return;
      }
      p.timers.delete(key);
      fire();
    };
    p.timers.set(
      key,
      this.clock.set(Math.max(0, dueAt - this.clock.now()), tick),
    );
  }

  // ---- custody primitives ---------------------------------------------

  private lose(p: Permit): void {
    if (p.disposition === 'lost') return;
    if (p.disposition === 'open') p.disposition = 'lost';
    else return; // already ended: finished response is not a loss
    if (p.phase === 'receiving' && !p.receiveComplete) {
      p.receive?.stop({ kind: 'lost' });
    }
    if (p.n !== null) this.teardown(p);
  }

  /** Deadline or drain: at most one safe 503, stop incomplete receive. */
  private refuseOpen(p: Permit): void {
    if (this.active !== p || p.phase === 'retired') return;
    if (p.n !== null) {
      this.fallback(p);
      if (p.phase === 'receiving' && !p.receiveComplete)
        p.receive?.stop({ kind: 'refused', code: 'web_unavailable' });
      return;
    }
    if (p.phase === 'receiving' && !p.receiveComplete) {
      this.reply(p, { code: 'web_unavailable' });
      p.receive?.stop({ kind: 'refused', code: 'web_unavailable' });
      return;
    }
    this.reply(p, { code: 'web_unavailable' });
  }

  private reply(p: Permit, reply: FixtureReply): void {
    if (this.active !== p || p.replied || p.disposition !== 'open') return;
    p.replied = true;
    // Unread or incomplete message: refusal carries Connection close.
    const ok = writeFixtureReply(p.res, reply, !p.receiveComplete);
    if (!ok && p.disposition === 'open') p.disposition = 'lost';
  }

  private eligible(p: Permit): boolean {
    return (
      this.active === p &&
      p.phase !== 'retired' &&
      p.phase !== 'settling' &&
      p.disposition === 'open' &&
      !p.replied &&
      !this.draining &&
      !p.res.destroyed &&
      !p.res.writableEnded &&
      this.clock.now() - p.admittedAt < DEADLINE_MS
    );
  }

  private advance(p: Permit, phase: Phase): boolean {
    if (!this.eligible(p)) return false;
    p.phase = phase;
    return true;
  }

  /** Ineligible at a phase boundary: one safe 503 if still open, else silent. */
  private refuseIneligible(p: Permit): void {
    this.reply(p, { code: 'web_unavailable' });
  }

  // ---- work ------------------------------------------------------------

  private async run(p: Permit): Promise<void> {
    const ctx = p.ctx as FixtureContext;
    try {
      if (!this.eligible(p)) {
        this.refuseIneligible(p);
        return;
      }
      const receive = beginFixtureReceive(p.req, ctx.framing);
      p.receive = receive;
      const result = await receive.result;
      if (result.kind === 'lost') {
        this.lose(p);
        return;
      }
      if (result.kind === 'refused') {
        this.reply(p, { code: result.code });
        return;
      }
      p.receiveComplete = true;
      // Cutoff holds even when the early timer has not yet fired.
      if (this.clock.now() - p.admittedAt >= RECEIVE_CUTOFF_MS) {
        this.refuseIneligible(p);
        return;
      }
      if (!this.eligible(p)) {
        this.refuseIneligible(p);
        return;
      }
      let input: ComputeInput | null = null;
      if (ctx.route === 'compute') {
        input = decodeCompute(result.bytes);
        if (input === null) {
          this.reply(p, { code: 'web_malformed' });
          return;
        }
      } else if (result.bytes.length !== 0) {
        this.reply(p, { code: 'web_malformed' });
        return;
      }
      if (!this.advance(p, 'authenticating')) {
        this.refuseIneligible(p);
        return;
      }
      let chain: Promise<D08PlayerResult>;
      try {
        chain = (
          this.lookupFixture as (c: FixtureContext) => Promise<D08PlayerResult>
        )(ctx);
      } catch {
        chain = Promise.reject(new Error('lookup'));
      }
      // The started dependency is awaited for real before release.
      p.chain = chain.then(swallow, swallow);
      let proof: D08PlayerResult;
      try {
        proof = await chain;
      } catch {
        this.reply(p, { code: 'web_unavailable' });
        return;
      }
      if (!this.advance(p, 'invoking')) {
        this.refuseIneligible(p);
        return;
      }
      if (proof.kind === 'refused') {
        this.reply(p, { code: proof.code });
        return;
      }
      if (proof.kind !== 'admitted') {
        this.reply(p, { code: 'web_unavailable' });
        return;
      }
      const { alphaAccountId, betaAccountId } = this.bindingValue as D08Binding;
      if (ctx.route === 'compute') {
        if (proof.accountId !== alphaAccountId) {
          this.reply(p, { code: 'web_forbidden' });
          return;
        }
      } else if (
        proof.accountId !==
        (ctx.route === 'alpha' ? alphaAccountId : betaAccountId)
      ) {
        this.reply(p, { code: 'web_not_found' });
        return;
      }
      const dto = projectFixture(ctx.route, input);
      if (!this.eligible(p)) {
        this.refuseIneligible(p);
        return;
      }
      this.reply(p, { dto, ownerTag: proof.ownerTag });
    } catch {
      this.reply(p, { code: 'web_unavailable' });
    } finally {
      await this.settle(p);
    }
  }

  private async settle(p: Permit): Promise<void> {
    p.phase = 'settling';
    try {
      const unsafe = !p.receiveComplete;
      if (unsafe) {
        p.receive?.stop({ kind: 'lost' });
        if (!p.replied && p.disposition === 'open') {
          p.replied = true;
          writeFixtureReply(p.res, { code: 'web_unavailable' }, true);
        }
        await closeUnsafeMessage(p.req, p.res, this.clock);
      }
      if (p.chain !== null) await p.chain;
    } catch {
      // Cleanup helpers do not reject; never let release depend on this.
    } finally {
      this.release(p);
    }
  }

  /** Final compare-and-clear release; only after required barriers settled. */
  private release(p: Permit): void {
    for (const handle of p.timers.values()) this.clock.clear(handle);
    p.timers.clear();
    p.receive?.dispose();
    for (const remove of p.removers) remove();
    p.removers.length = 0;
    p.phase = 'retired';
    if (this.active === p) this.active = null;
    p.resolveSettled();
  }

  // ---- selected narrative mode ----------------------------------------

  private nWritable(p: Permit): boolean {
    return (
      !p.res.destroyed &&
      !p.res.writableEnded &&
      p.n?.socket?.destroyed !== true &&
      !p.req.aborted &&
      !(p.req.destroyed && !p.req.complete)
    );
  }

  private nEligible(p: Permit): boolean {
    const n = p.n;
    return (
      n !== null &&
      this.active === p &&
      p.phase !== 'retired' &&
      p.phase !== 'settling' &&
      p.disposition === 'open' &&
      !p.replied &&
      !this.draining &&
      this.nWritable(p) &&
      this.clock.now() < n.monotonicEndMs
    );
  }

  private nAdvance(p: Permit, phase: Phase): boolean {
    if (!this.nEligible(p)) return false;
    p.phase = phase;
    return true;
  }

  /**
   * One narrative write through the guarded native writer. `gated` writes
   * require eligibility again after serialization; ungated is only the one
   * safe host or ambiguity reply.
   */
  private nWrite(
    p: Permit,
    reply: NarrativeReply,
    gated: boolean,
  ): 'committed' | 'invalid' | 'ineligible' | 'lost' {
    const n = p.n;
    if (
      n === null ||
      this.active !== p ||
      p.replied ||
      n.writing ||
      p.disposition !== 'open'
    )
      return 'lost';
    const ctx = p.ctx as NarrativeContext;
    n.writing = true;
    let result: 'committed' | 'invalid' | 'ineligible' | 'lost';
    try {
      result = writeNarrativeReply(
        p.res,
        ctx.descriptor,
        ctx.expectedTag,
        reply,
        !p.receiveComplete,
        gated ? () => this.nEligible(p) || false : undefined,
      );
    } catch {
      result = 'lost';
    } finally {
      n.writing = false;
    }
    if (result === 'committed') {
      p.replied = true;
    } else if (result === 'lost') {
      p.replied = true;
      this.lose(p);
    }
    this.sample(p);
    if (p.disposition === 'open' && !this.nWritable(p) && !p.res.writableEnded)
      this.lose(p);
    return result;
  }

  /** Host reply: one safe typed refusal if still open. */
  private nHost(p: Permit, code: RefusalCode): void {
    const result = this.nWrite(p, { kind: 'host', code }, false);
    if (result === 'invalid' || result === 'ineligible') this.nForce(p);
  }

  /** The reply failed without touching the response: tear the connection down. */
  private nForce(p: Permit): void {
    if (p.disposition === 'open') p.disposition = 'lost';
    p.replied = true;
    this.teardown(p);
  }

  /**
   * At most one static safe local reply: host unavailable before any invocation
   * attempt, a domain-shaped ambiguity after one. Never a definitive refusal,
   * private DTO or owner tag; never recursive.
   */
  private fallback(p: Permit): void {
    const n = p.n;
    if (
      n === null ||
      this.active !== p ||
      p.replied ||
      p.disposition !== 'open'
    )
      return;
    if (!this.nWritable(p)) return;
    const ctx = p.ctx as NarrativeContext;
    const reply: NarrativeReply = !n.invocationAttempted
      ? { kind: 'host', code: 'web_unavailable' }
      : {
          kind: 'domain',
          code:
            ctx.descriptor.method === 'PUT'
              ? 'admission-unknown'
              : 'observation-unavailable',
        };
    const result = this.nWrite(p, reply, false);
    if (result === 'invalid' || result === 'ineligible') this.nForce(p);
  }

  private async runNarrative(p: Permit): Promise<void> {
    const ctx = p.ctx as NarrativeContext;
    const n = p.n as NarrativeState;
    try {
      if (!this.nEligible(p)) {
        this.fallback(p);
        return;
      }
      const receive = beginNarrativeReceive(
        p.req,
        ctx.framing,
        ctx.descriptor.requestCap,
      );
      p.receive = receive;
      const received = await receive.result;
      if (received.kind === 'lost') {
        this.lose(p);
        return;
      }
      if (received.kind === 'refused') {
        this.nHost(p, received.code);
        return;
      }
      p.receiveComplete = true;
      if (this.clock.now() - p.admittedAt >= RECEIVE_CUTOFF_MS) {
        this.fallback(p);
        return;
      }
      if (!this.nEligible(p)) {
        this.fallback(p);
        return;
      }
      let input: ReturnType<typeof decodeNarrativeRequest>;
      try {
        input = decodeNarrativeRequest(ctx.descriptor, received.bytes);
      } catch {
        this.nHost(p, 'web_unavailable');
        return;
      }
      if (input.kind === 'refused') {
        this.nHost(p, input.code);
        return;
      }
      if (input.kind === 'command') n.command = input.command;
      if (!this.nAdvance(p, 'authenticating')) {
        this.fallback(p);
        return;
      }
      const lookup = this.lookupNarrative as (
        c: NarrativeContext,
      ) => Promise<D08PlayerResult>;
      let chain: Promise<D08PlayerResult>;
      try {
        chain = lookup(ctx);
      } catch {
        chain = Promise.reject(new Error('lookup'));
      }
      p.chain = chain.then(swallow, swallow);
      let proof: D08PlayerResult;
      try {
        proof = await chain;
      } catch {
        this.nHost(p, 'web_unavailable');
        return;
      }
      if (!this.nAdvance(p, 'invoking')) {
        this.fallback(p);
        return;
      }
      if (proof.kind === 'refused') {
        this.nHost(p, proof.code);
        return;
      }
      if (
        proof.kind !== 'admitted' ||
        typeof proof.ownerTag !== 'string' ||
        !ANY_TAG.test(proof.ownerTag)
      ) {
        this.nHost(p, 'web_unavailable');
        return;
      }
      // Staff or foreign tags never reach a use case; the player tag must match.
      if (
        !PLAYER_TAG.test(proof.ownerTag) ||
        proof.ownerTag !== ctx.expectedTag
      ) {
        this.nHost(p, 'web_owner_changed');
        return;
      }
      const started = this.nInvoke(p, ctx, input, proof);
      if (started === null) {
        this.fallback(p);
        return;
      }
      p.chain = started.then(swallow, swallow);
      let outcome: NarrativePortResult<unknown> | undefined;
      try {
        outcome = await started;
      } catch {
        outcome = undefined;
      }
      if (!this.nEligible(p)) {
        this.fallback(p);
        return;
      }
      let result: 'committed' | 'invalid' | 'ineligible' | 'lost' = 'invalid';
      if (outcome?.kind === 'success') {
        result = this.nWrite(
          p,
          {
            kind: 'success',
            value: outcome.value,
            command: n.command,
            ownerTag: proof.ownerTag,
          },
          true,
        );
      } else if (outcome?.kind === 'domain') {
        result = this.nWrite(p, { kind: 'domain', code: outcome.code }, true);
      }
      if (result === 'invalid' || result === 'ineligible') this.fallback(p);
    } catch {
      this.fallback(p);
    } finally {
      await this.settleNarrative(p);
    }
  }

  /** Starts exactly one named callback, or returns null when it cannot start. */
  private nInvoke(
    p: Permit,
    ctx: NarrativeContext,
    input: Exclude<
      ReturnType<typeof decodeNarrativeRequest>,
      { kind: 'refused' }
    >,
    proof: PlayerProof,
  ): Promise<NarrativePortResult<unknown>> | null {
    const n = p.n as NarrativeState;
    const ports = this.ports as NarrativeLanePorts;
    const now = this.clock.now();
    const wall = this.wallNow();
    const remaining = Math.floor(
      Math.min(n.monotonicEndMs - now, n.wallEndEpochMs - wall),
    );
    if (!(remaining > 0)) return null;
    const deadline: NarrativeDeadline = Object.freeze({
      monotonicEndMs: Math.min(n.monotonicEndMs, now + remaining),
      wallEndEpochMs: Math.min(n.wallEndEpochMs, wall + remaining),
    });
    const canStart = (): boolean =>
      this.active === p &&
      p.phase === 'invoking' &&
      p.disposition === 'open' &&
      !p.replied &&
      !this.draining &&
      this.nWritable(p) &&
      this.clock.now() < deadline.monotonicEndMs &&
      this.wallNow() < deadline.wallEndEpochMs;
    const invocation: NarrativeInvocation = Object.freeze({
      proof: Object.freeze({ ...proof }),
      deadline,
      canStart,
    });
    const route = ctx.descriptor.route;
    const command =
      input.kind === 'command'
        ? (deepFreeze(structuredClone(input.command)) as CommandV1)
        : null;
    let call: (() => Promise<NarrativePortResult<unknown>>) | null = null;
    switch (route.id) {
      case 'opening':
        if (command?.kind === 'opening.v1')
          call = () => ports.submitOpening(invocation, command);
        break;
      case 'decision':
        if (command?.kind === 'decision.v1')
          call = () => ports.submitDecision(invocation, command);
        break;
      case 'operation':
        if (input.kind === 'read')
          call = () =>
            ports.readOperation(invocation, {
              clientOperationId: route.clientOperationId,
            });
        break;
      case 'current':
        if (input.kind === 'read')
          call = () =>
            ports.readCurrent(invocation, { campaignId: route.campaignId });
        break;
      case 'history':
        if (input.kind === 'read')
          call = () =>
            ports.readHistory(invocation, {
              campaignId: route.campaignId,
              ...(route.limit !== undefined ? { limit: route.limit } : {}),
              ...(route.beforeSequence !== undefined
                ? { beforeSequence: route.beforeSequence }
                : {}),
            });
        break;
      case 'scene':
        if (input.kind === 'read')
          call = () =>
            ports.readScene(invocation, {
              campaignId: route.campaignId,
              sequence: route.sequence,
            });
        break;
      case 'collection':
        if (input.kind === 'read')
          call = () =>
            ports.listCampaigns(invocation, {
              ...(route.cursor !== undefined ? { cursor: route.cursor } : {}),
              ...(route.limit !== undefined ? { limit: route.limit } : {}),
            });
        break;
      default:
        break;
    }
    if (call === null || !canStart()) return null;
    // Conservatively unknown from here, including a synchronous throw.
    n.invocationAttempted = true;
    try {
      return call();
    } catch {
      return Promise.reject(new Error('invocation'));
    }
  }

  private async settleNarrative(p: Permit): Promise<void> {
    const n = p.n as NarrativeState;
    p.phase = 'settling';
    try {
      if (!p.receiveComplete) {
        p.receive?.stop({ kind: 'lost' });
        if (!p.replied && p.disposition === 'open')
          this.nHost(p, 'web_unavailable');
        try {
          await closeUnsafeMessage(p.req, p.res, this.clock);
        } catch {
          this.teardown(p);
        }
        this.sample(p);
        await n.socketSettled;
      } else if (p.disposition === 'lost') {
        this.teardown(p);
        await n.socketSettled;
      } else if (p.replied || n.writerFinished) {
        this.sample(p);
        await n.writerSettled;
      } else {
        // No reply is possible: close the connection for real.
        this.teardown(p);
        await n.socketSettled;
      }
      if (p.chain !== null) await p.chain;
    } catch {
      // Cleanup helpers do not reject; release depends only on real barriers.
    } finally {
      this.release(p);
    }
  }
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}
