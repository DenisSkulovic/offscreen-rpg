import type {
  AcquireOutcome,
  CallOptions,
  CancelOutcome,
  DisposeOutcome,
  ImageGenerator,
  ImageOffer,
  ImageProviderClient,
  ImageRequest,
  PreparedImageJob,
  ProviderImage,
  ResultOutcome,
  StatusOutcome,
  SubmitOptions,
  SubmitOutcome,
} from './image-generator.types.js';
import { checkRequestId, prepareJob } from './request.rules.js';

/** One provider image job, one bounded step per call, over the provider's client. */
export class ImageGeneratorService implements ImageGenerator {
  readonly supplier: ImageOffer['supplier'];
  readonly model: string;
  private readonly unitPriceMicrousd: number;

  constructor(
    private readonly client: ImageProviderClient,
    offer: ImageOffer,
  ) {
    this.supplier = offer.supplier;
    this.model = offer.model;
    this.unitPriceMicrousd = offer.unitPriceMicrousd;
  }

  prepare(request: ImageRequest): PreparedImageJob {
    return prepareJob(request, this.unitPriceMicrousd);
  }

  async submit(
    job: PreparedImageJob,
    options: SubmitOptions,
  ): Promise<SubmitOutcome> {
    return (
      this.refuseSend(job.body, options) ??
      this.client.submit(job, options.signal)
    );
  }

  async status(
    requestId: string,
    options: CallOptions = {},
  ): Promise<StatusOutcome> {
    checkRequestId(requestId);
    return this.client.status(requestId, options.signal);
  }

  async result(
    requestId: string,
    options: CallOptions = {},
  ): Promise<ResultOutcome> {
    checkRequestId(requestId);
    return this.client.result(requestId, options.signal);
  }

  async cancel(
    requestId: string,
    options: CallOptions = {},
  ): Promise<CancelOutcome> {
    checkRequestId(requestId);
    return this.client.cancel(requestId, options.signal);
  }

  async dispose(
    requestId: string,
    options: CallOptions = {},
  ): Promise<DisposeOutcome> {
    checkRequestId(requestId);
    return this.client.dispose(requestId, options.signal);
  }

  acquire(
    image: ProviderImage,
    expected: { readonly width: number; readonly height: number },
    options: CallOptions = {},
  ): Promise<AcquireOutcome> {
    return this.client.acquire(image, expected, options.signal);
  }

  /**
   * PIX-6: the caller's permit for one send, asked with the exact bytes before any I/O. Gives the
   * `not_sent` outcome that ends the submission, or undefined when the bytes may be sent.
   */
  private refuseSend(
    body: string,
    { permit, signal }: SubmitOptions,
  ): SubmitOutcome | undefined {
    if (signal?.aborted === true) {
      return { kind: 'not_sent', reason: 'aborted' };
    }
    // Only `true` permits: the port's declared type is not trusted at run time (PIX-35).
    const allowed: unknown = permit(body);
    return allowed === true
      ? undefined
      : { kind: 'not_sent', reason: 'permit_refused' };
  }
}
