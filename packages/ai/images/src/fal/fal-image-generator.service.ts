import type {
  AcquireOutcome,
  CallOptions,
  CancelOutcome,
  DisposeOutcome,
  ImageGenerator,
  ImageRequest,
  PreparedImageJob,
  ProviderImage,
  ResultOutcome,
  StatusOutcome,
  SubmitOptions,
  SubmitOutcome,
} from '../image-job/image-generator.types.js';
import { checkRequestId, prepareJob } from '../image-job/request.rules.js';
import type { SendPermitService } from '../image-job/send-permit.service.js';
import type { FalAcquisitionService } from './fal-acquisition.service.js';
import {
  readCancelResponse,
  readDisposeResponse,
} from './fal-cleanup.rules.js';
import {
  readResultResponse,
  readStatusResponse,
  readSubmitResponse,
} from './fal-job.rules.js';
import type { FalQueueClient } from './fal-queue.client.js';

/**
 * The live generator over fal's documented queue HTTP API (PIX-1 to PIX-14, PIX-23).
 * The methods are own properties: a caller wraps a generator by spreading it and replacing one.
 */
export class FalImageGeneratorService implements ImageGenerator {
  readonly supplier = 'fal';
  readonly model: string;
  private readonly unitPriceMicrousd: number;

  constructor(
    private readonly queue: FalQueueClient,
    private readonly permits: SendPermitService,
    private readonly acquisition: FalAcquisitionService,
    offer: { readonly model: string; readonly unitPriceMicrousd: number },
  ) {
    this.model = offer.model;
    this.unitPriceMicrousd = offer.unitPriceMicrousd;
  }

  readonly prepare = (request: ImageRequest): PreparedImageJob => {
    return prepareJob(request, this.unitPriceMicrousd);
  };

  readonly submit = async (
    job: PreparedImageJob,
    options: SubmitOptions,
  ): Promise<SubmitOutcome> => {
    const refused = this.permits.refuseSend(job.body, options);
    if (refused !== undefined) {
      return refused;
    }
    return readSubmitResponse(
      await this.queue.submit(job.body, options.signal),
    );
  };

  readonly status = async (
    requestId: string,
    options: CallOptions = {},
  ): Promise<StatusOutcome> => {
    checkRequestId(requestId);
    const sent = await this.queue.readStatus(requestId, options.signal);
    return readStatusResponse(sent, requestId);
  };

  readonly result = async (
    requestId: string,
    options: CallOptions = {},
  ): Promise<ResultOutcome> => {
    checkRequestId(requestId);
    const sent = await this.queue.readResult(requestId, options.signal);
    return readResultResponse(sent, requestId);
  };

  readonly cancel = async (
    requestId: string,
    options: CallOptions = {},
  ): Promise<CancelOutcome> => {
    checkRequestId(requestId);
    return readCancelResponse(
      await this.queue.cancel(requestId, options.signal),
    );
  };

  readonly dispose = async (
    requestId: string,
    options: CallOptions = {},
  ): Promise<DisposeOutcome> => {
    checkRequestId(requestId);
    return readDisposeResponse(
      await this.queue.deletePayloads(requestId, options.signal),
    );
  };

  readonly acquire = (
    image: ProviderImage,
    expected: { readonly width: number; readonly height: number },
    options?: CallOptions,
  ): Promise<AcquireOutcome> => {
    return this.acquisition.acquire(image, expected, options);
  };
}
