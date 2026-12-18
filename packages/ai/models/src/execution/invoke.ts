// One bounded generation step (CONTRACT, Invocation and Supplier evidence): the permit-gated send, a validated result,
// the facts of what may have been spent, and the supplier's own record of the charge. The caller runs the step's
// lifecycle (reserve, authorize, settle) around it.
import type { ModelMessage } from 'ai';
import { readResult } from './classify.js';
import {
  outcomeOf,
  stepFailure,
  type Cause,
  type LaneNativeResult,
  type LaneStepObservation,
  type Sent,
} from './result.js';
import { createPreviewHandoff } from './preview-handoff.js';
import type { StepContext, StepRequest } from './step-invoker.js';
import type { Transport } from './transport.js';
import { supplierCharge, type SupplierCharge } from './supplier-charge.js';

export interface InvokeContext {
  /** The step's absolute deadline, epoch milliseconds. */
  readonly deadlineAt: number;
  /** Synchronous permit port: the exact request bytes; anything but `true` sends nothing. */
  readonly consume: (bytes: Uint8Array) => boolean;
  /** Called once with the provider effect id, as soon as it is seen. Never awaited. */
  readonly onEffectId?: (id: string) => void | Promise<void>;
  /** Best-effort preview of the text. Never awaited; `false` or a rejection turns preview off. */
  readonly preview?: (text: string) => Promise<unknown>;
}

export interface StepTokens {
  readonly input?: number;
  readonly output?: number;
}

export interface StepOutcome {
  readonly result: LaneStepObservation<ModelMessage, unknown>;
  /** False only when the request was proven unsent: the permit was never asked, or refused. */
  readonly possiblySent: boolean;
  readonly effectId?: string;
  readonly tokens: StepTokens;
  /** Present exactly when the step was possibly sent. */
  readonly charge?: SupplierCharge;
  readonly cleanup: 'confirmed' | 'unconfirmed';
}

export interface InvokeDependencies {
  readonly transport: Transport;
  readonly model: string;
  /** The routing's provider allowlist; the record must name its first provider. */
  readonly providerId: string;
  readonly cleanupMs: number;
  readonly invokeNative: (
    request: StepRequest,
    ctx: StepContext,
  ) => Promise<LaneNativeResult<ModelMessage, unknown>>;
}

/** Preview queue policy: beyond these waiting for the publisher, preview turns off. */
const PREVIEW = { maxChunks: 1024, maxBytes: 256 * 1024, drainMs: 1_000 };

const unsent = (
  result: LaneStepObservation<ModelMessage, unknown>,
): StepOutcome => ({
  result,
  possiblySent: false,
  tokens: {},
  cleanup: 'confirmed',
});

const notify = (port: InvokeContext['onEffectId'], id: string): void => {
  if (port === undefined) {
    return;
  }
  queueMicrotask(() => {
    try {
      void Promise.resolve(port(id)).catch(() => undefined);
    } catch {
      // the effect-id port never reaches the step
    }
  });
};

export async function invokeStep(
  deps: InvokeDependencies,
  request: StepRequest,
  ctx: InvokeContext,
): Promise<StepOutcome> {
  const early = refusedBeforeSend(request, ctx);
  if (early !== undefined) {
    return unsent(early);
  }
  const clock = stepClock(request.abortSignal, ctx.deadlineAt);
  const exchange: Exchange = { asked: false, refused: false, conflict: false };
  const preview =
    ctx.preview && createPreviewHandoff({ ...PREVIEW, publish: ctx.preview });
  let sent: Sent<ModelMessage, unknown> | 'hung';
  try {
    sent = await bounded(
      deps.invokeNative(
        { ...request, abortSignal: clock.stop },
        { ...portsFor(ctx, exchange), ...(preview && { preview }) },
      ),
      clock.stop,
      deps.cleanupMs,
    );
  } finally {
    clock.clear();
    preview?.drain().catch(() => undefined);
  }
  const cause = clock.causeNow();
  if (!exchange.asked || exchange.refused) {
    return unsent(notSent(cause, exchange.asked));
  }
  return sentOutcome(deps, request, ctx, { sent, exchange, cause });
}

const notSent = (cause: Cause | undefined, asked: boolean) =>
  cause === undefined
    ? stepFailure('refused', asked ? 'permit-refused' : 'not-sent')
    : stepFailure(cause === 'caller-abort' ? 'cancelled' : 'refused', cause);

function refusedBeforeSend(request: StepRequest, ctx: InvokeContext) {
  if (request.abortSignal.aborted) {
    return stepFailure('cancelled', 'caller-abort');
  }
  return ctx.deadlineAt > Date.now()
    ? undefined
    : stepFailure('refused', 'deadline-exhausted');
}

/** One stop signal for a caller abort or the deadline, and why the step must stop now; a caller abort wins. */
function stepClock(caller: AbortSignal, deadlineAt: number) {
  const expiry = new AbortController();
  const timer = setTimeout(() => {
    expiry.abort();
  }, deadlineAt - Date.now());
  return {
    stop: AbortSignal.any([caller, expiry.signal]),
    clear: () => {
      clearTimeout(timer);
    },
    causeNow: (): Cause | undefined => {
      if (caller.aborted) {
        return 'caller-abort';
      }
      return expiry.signal.aborted || Date.now() >= deadlineAt
        ? 'deadline-exhausted'
        : undefined;
    },
  };
}

/** What the one send did, as its ports saw it. */
interface Exchange {
  asked: boolean;
  refused: boolean;
  effectId?: string;
  /** A second, different effect id was seen. */
  conflict: boolean;
}

function portsFor(ctx: InvokeContext, exchange: Exchange) {
  return {
    consume: (bytes: Uint8Array) => {
      exchange.asked = true;
      exchange.refused = !ctx.consume(bytes);
      return !exchange.refused;
    },
    onEffectId: (id: string) => {
      if (exchange.effectId === undefined) {
        exchange.effectId = id;
        notify(ctx.onEffectId, id);
      } else if (id !== exchange.effectId) {
        exchange.conflict = true;
      }
    },
  };
}

async function sentOutcome(
  deps: InvokeDependencies,
  request: StepRequest,
  ctx: InvokeContext,
  step: {
    readonly sent: Sent<ModelMessage, unknown> | 'hung';
    readonly exchange: Exchange;
    readonly cause: Cause | undefined;
  },
): Promise<StepOutcome> {
  const { sent, exchange } = step;
  const read = readResult(
    {
      finalOnly: request.tools === undefined,
      exposure: Object.keys(request.tools ?? {}),
      terminal: request.output === undefined ? 'text' : 'object',
    },
    sent,
  );
  const tokens =
    sent !== 'hung' && !sent.threw ? (sent.native.tokens ?? {}) : {};
  return {
    result: outcomeOf(read, step.cause),
    possiblySent: true,
    ...(exchange.effectId === undefined ? {} : { effectId: exchange.effectId }),
    tokens,
    charge: await supplierCharge(deps, {
      exchange,
      tokens,
      streamCost: read.cost.state === 'known' ? read.cost.value : undefined,
      deadlineAt: ctx.deadlineAt,
      signal: request.abortSignal,
    }),
    cleanup: read.cleanup,
  };
}

/** Waits for the call; once the step is told to stop, at most `cleanupMs` more, after which the call is hung. */
async function bounded<Msg, Obj>(
  work: Promise<LaneNativeResult<Msg, Obj>>,
  stop: AbortSignal,
  cleanupMs: number,
): Promise<Sent<Msg, Obj> | 'hung'> {
  const call = work.then(
    (native): Sent<Msg, Obj> => ({ threw: false, native }),
    (): Sent<Msg, Obj> => ({ threw: true }),
  );
  let onStop = (): void => undefined;
  const stopped = new Promise<'stopped'>((resolve) => {
    onStop = () => {
      resolve('stopped');
    };
    if (stop.aborted) {
      onStop();
    } else {
      stop.addEventListener('abort', onStop, { once: true });
    }
  });
  let cleanup: ReturnType<typeof setTimeout> | undefined;
  try {
    const first = await Promise.race([call, stopped]);
    if (first !== 'stopped') {
      return first;
    }
    return await Promise.race([
      call,
      new Promise<'hung'>((resolve) => {
        cleanup = setTimeout(() => {
          resolve('hung');
        }, cleanupMs);
      }),
    ]);
  } finally {
    clearTimeout(cleanup);
    stop.removeEventListener('abort', onStop);
  }
}
