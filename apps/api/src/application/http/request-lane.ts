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
import {
  decodeCompute,
  projectFixture,
  type ComputeInput,
} from '../fixtures/contract.js';
import type { D08PlayerResult } from '../identity/player.js';
import {
  beginFixtureReceive,
  closeUnsafeMessage,
  productionLaneClock,
  type FixtureReceive,
  type LaneClock,
} from './receive.js';
import { writeFixtureReply, type FixtureReply } from './response.js';
import {
  getFixtureContext,
  type FixtureContext,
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
  readonly ctx: FixtureContext;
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

export type FixtureLaneOptions = {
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
  private readonly binding: D08Binding;
  private readonly lookup: (ctx: FixtureContext) => Promise<D08PlayerResult>;
  private readonly clock: LaneClock;
  private readonly onStuck: (() => void) | undefined;
  private readonly onDrainStart: ((occupied: boolean) => void) | undefined;
  private readonly onDrainSettled: (() => void) | undefined;
  private active: Permit | null = null;
  private draining = false;
  private drainSettlement: Promise<void> = Promise.resolve();

  constructor(options: FixtureLaneOptions) {
    this.binding = options.binding;
    this.lookup = options.lookup;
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
      const ctx = getFixtureContext(req);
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

  // ---- admission -------------------------------------------------------

  private async refuseWithoutPermit(
    req: IncomingMessage,
    res: ServerResponse,
    code: RefusalCode,
  ): Promise<void> {
    // Existing safe refusal with Connection close, then bounded actual cleanup.
    writeFixtureReply(res, { code }, true);
    await closeUnsafeMessage(req, res, this.clock);
  }

  private acquire(
    req: IncomingMessage,
    res: ServerResponse,
    ctx: FixtureContext,
  ): Permit {
    let resolveSettled!: () => void;
    const settled = new Promise<void>((resolve) => {
      resolveSettled = resolve;
    });
    const p: Permit = {
      admittedAt: this.clock.now(),
      req,
      res,
      ctx,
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
    this.arm(p, 'deadline', p.admittedAt + DEADLINE_MS, () =>
      this.refuseOpen(p),
    );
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
      if (live() && p.disposition === 'open') p.disposition = 'ended';
    };
    const onResClose = (): void => {
      if (live() && !res.writableFinished) this.lose(p);
    };
    const onSocketClose = (): void => {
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
  }

  /** Deadline or drain: at most one safe 503, stop incomplete receive. */
  private refuseOpen(p: Permit): void {
    if (this.active !== p || p.phase === 'retired') return;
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
    try {
      if (!this.eligible(p)) {
        this.refuseIneligible(p);
        return;
      }
      const receive = beginFixtureReceive(p.req, p.ctx.framing);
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
      if (p.ctx.route === 'compute') {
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
        chain = this.lookup(p.ctx);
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
      const { alphaAccountId, betaAccountId } = this.binding;
      if (p.ctx.route === 'compute') {
        if (proof.accountId !== alphaAccountId) {
          this.reply(p, { code: 'web_forbidden' });
          return;
        }
      } else if (
        proof.accountId !==
        (p.ctx.route === 'alpha' ? alphaAccountId : betaAccountId)
      ) {
        this.reply(p, { code: 'web_not_found' });
        return;
      }
      const dto = projectFixture(p.ctx.route, input);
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
      for (const handle of p.timers.values()) this.clock.clear(handle);
      p.timers.clear();
      p.receive?.dispose();
      for (const remove of p.removers) remove();
      p.removers.length = 0;
      p.phase = 'retired';
      if (this.active === p) this.active = null;
      p.resolveSettled();
    }
  }
}
