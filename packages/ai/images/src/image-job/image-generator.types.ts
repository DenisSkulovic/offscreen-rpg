/** The live generator: fal's queue API over plain HTTP (PIX-1). */
export interface FalGeneratorConfig {
  readonly kind: 'fal';
  /** The fal key, sent only in the Authorization header. */
  readonly credentials: string;
  /** The fal endpoint id, such as `fal-ai/flux/schnell`. */
  readonly model: string;
  /** The model's price in micro-USD per megapixel (PIX-4). */
  readonly unitPriceMicrousd: number;
  /** The transport; the global fetch when absent. */
  readonly fetch?: typeof fetch;
}

/** What a scripted job does at each step of its lifecycle (PIX-15). */
interface ScriptedImageScript {
  readonly submit: 'accept' | 'lost' | 'lost_with_id';
  /** Time from submission to completion; the first half is queued, the second running. */
  readonly delayMs: number;
  readonly result: 'success' | 'failure' | 'expired' | 'flagged';
  readonly image: 'valid' | 'invalid';
  /** The exact cost a scripted success reports, as USD decimal text. */
  readonly costUsd: string;
  /** What `cancel` answers; `cancelled` when absent. */
  readonly cancel?: CancelOutcome['kind'];
  /** What `dispose` answers; `disposed` when absent. */
  readonly dispose?: DisposeOutcome['kind'];
}

export interface ScriptedGeneratorConfig {
  readonly kind: 'scripted';
  readonly model: string;
  readonly unitPriceMicrousd: number;
  readonly script: ScriptedImageScript;
  /** Milliseconds since the epoch; `Date.now` when absent. */
  readonly clock?: () => number;
}

export type ImageGeneratorConfig = FalGeneratorConfig | ScriptedGeneratorConfig;

export interface ImageRequest {
  readonly prompt: string;
  readonly width: number;
  readonly height: number;
}

/** The exact request of one job and its quote (PIX-3, PIX-4). */
export interface PreparedImageJob {
  readonly body: string;
  readonly sha256: string;
  readonly quoteMicrousd: bigint;
  readonly width: number;
  readonly height: number;
}

/** The supplier's evidence of what a job cost (PIX-11). */
export type ChargeEvidence =
  | {
      readonly state: 'exact';
      readonly costUsd: string;
      readonly effectId: string;
    }
  | {
      readonly state: 'unresolved';
      readonly effectId: string;
      readonly billableUnits?: string;
    };

export type SubmitOutcome =
  | { readonly kind: 'accepted'; readonly requestId: string }
  | {
      readonly kind: 'not_sent';
      readonly reason: 'permit_refused' | 'aborted';
    }
  | {
      readonly kind: 'unknown';
      readonly reason:
        'transport' | 'deadline' | 'aborted' | 'http_status' | 'malformed';
      readonly requestId?: string;
    };

export type StatusOutcome =
  | { readonly kind: 'queued' | 'running' | 'completed' | 'not_found' }
  | {
      readonly kind: 'failed';
      readonly errorType: string;
      readonly charge: ChargeEvidence;
    }
  | { readonly kind: 'unavailable'; readonly reason: CallFailure };

/** What the provider did with a request to stop a job (PIX-25). */
export type CancelOutcome =
  | {
      readonly kind:
        'cancelled' | 'cancel_requested' | 'finished' | 'not_found';
    }
  | { readonly kind: 'unavailable'; readonly reason: CallFailure };

/** What the provider did with a request to delete a job's data (PIX-26). */
export type DisposeOutcome =
  | { readonly kind: 'disposed' | 'not_finished' | 'not_found' }
  | { readonly kind: 'unavailable'; readonly reason: CallFailure };

/** A generated image as the provider described it; its URL is not an asset. */
export interface ProviderImage {
  readonly url: string;
  readonly contentType?: string;
  readonly width?: number;
  readonly height?: number;
}

export type ResultOutcome =
  | {
      readonly kind: 'succeeded';
      readonly image: ProviderImage;
      readonly flagged: boolean;
      readonly charge: ChargeEvidence;
    }
  | { readonly kind: 'invalid'; readonly charge: ChargeEvidence }
  | { readonly kind: 'expired' }
  | Unanswered;

export type AcquireOutcome =
  | {
      readonly kind: 'acquired';
      readonly bytes: Uint8Array;
      readonly sha256: string;
      readonly contentType: 'image/jpeg' | 'image/png';
      readonly width: number;
      readonly height: number;
    }
  | { readonly kind: 'refused' | 'expired' }
  | {
      readonly kind: 'invalid';
      readonly reason: 'type' | 'signature' | 'dimensions' | 'too_large';
    }
  | Unanswered;

/** PIX-45: a read of what was made got no usable answer. */
interface Unanswered {
  readonly kind: 'unavailable';
  readonly reason: CallFailure;
  /** The supplier refused the request itself, so asking again brings the same answer. */
  readonly lasting?: true;
}

/** Why a read did not answer. */
export type CallFailure =
  'transport' | 'deadline' | 'aborted' | 'http_status' | 'malformed';

export interface CallOptions {
  readonly signal?: AbortSignal;
}

export interface SubmitOptions extends CallOptions {
  /** Called once with the exact bytes before any I/O; only `true` lets them be sent. */
  readonly permit: (body: string) => boolean;
}

/** One asynchronous image job, one bounded step per call (PIX-6 to PIX-15). */
export interface ImageGenerator {
  readonly supplier: 'fal' | 'scripted';
  readonly model: string;
  prepare(request: ImageRequest): PreparedImageJob;
  submit(job: PreparedImageJob, options: SubmitOptions): Promise<SubmitOutcome>;
  status(requestId: string, options?: CallOptions): Promise<StatusOutcome>;
  result(requestId: string, options?: CallOptions): Promise<ResultOutcome>;
  cancel(requestId: string, options?: CallOptions): Promise<CancelOutcome>;
  dispose(requestId: string, options?: CallOptions): Promise<DisposeOutcome>;
  acquire(
    image: ProviderImage,
    expected: { readonly width: number; readonly height: number },
    options?: CallOptions,
  ): Promise<AcquireOutcome>;
}

/** What a generator offers: who bills, for which model, at what price (PIX-2, PIX-4). */
export interface ImageOffer {
  readonly supplier: ImageGenerator['supplier'];
  readonly model: string;
  readonly unitPriceMicrousd: number;
}

/**
 * The port behind the service: one provider's answer to each step. The service has already checked
 * the caller's permit and the request id.
 */
export interface ImageProviderClient {
  submit(
    job: PreparedImageJob,
    signal: AbortSignal | undefined,
  ): Promise<SubmitOutcome>;
  status(
    requestId: string,
    signal: AbortSignal | undefined,
  ): Promise<StatusOutcome>;
  result(
    requestId: string,
    signal: AbortSignal | undefined,
  ): Promise<ResultOutcome>;
  cancel(
    requestId: string,
    signal: AbortSignal | undefined,
  ): Promise<CancelOutcome>;
  dispose(
    requestId: string,
    signal: AbortSignal | undefined,
  ): Promise<DisposeOutcome>;
  acquire(
    image: ProviderImage,
    expected: { readonly width: number; readonly height: number },
    signal: AbortSignal | undefined,
  ): Promise<AcquireOutcome>;
}
