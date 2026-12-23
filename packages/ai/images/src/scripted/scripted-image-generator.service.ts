import { randomUUID } from 'node:crypto';
import { validateImage } from '../image-job/image-format.rules.js';
import type {
  AcquireOutcome,
  CancelOutcome,
  DisposeOutcome,
  ImageGenerator,
  ImageRequest,
  PreparedImageJob,
  ProviderImage,
  ResultOutcome,
  ScriptedGeneratorConfig,
  StatusOutcome,
  SubmitOptions,
  SubmitOutcome,
} from '../image-job/image-generator.types.js';
import { checkRequestId, prepareJob } from '../image-job/request.rules.js';
import type { SendPermitService } from '../image-job/send-permit.service.js';
import {
  readScriptedId,
  SCRIPTED_URL,
  scriptedCancel,
  scriptedDispose,
  scriptedResult,
  scriptedStatus,
  scriptedSubmission,
} from './scripted-job.rules.js';
import { greyPng } from './scripted-png.mapper.js';

/**
 * The scripted generator: the live lifecycle without a network (PIX-15).
 * The methods are own properties: a caller wraps a generator by spreading it and replacing one.
 */
export class ScriptedImageGeneratorService implements ImageGenerator {
  readonly supplier = 'scripted';
  readonly model: string;

  constructor(
    private readonly config: ScriptedGeneratorConfig,
    /** Milliseconds since the epoch. */
    private readonly clock: () => number,
    private readonly permits: SendPermitService,
  ) {
    this.model = config.model;
  }

  readonly prepare = (request: ImageRequest): PreparedImageJob => {
    return prepareJob(request, this.config.unitPriceMicrousd);
  };

  readonly submit = (
    job: PreparedImageJob,
    options: SubmitOptions,
  ): Promise<SubmitOutcome> => {
    const refused = this.permits.refuseSend(job.body, options);
    if (refused !== undefined) {
      return Promise.resolve(refused);
    }
    const requestId = `scripted-${String(this.clock())}-${String(job.width)}x${String(job.height)}-${randomUUID()}`;
    return Promise.resolve(scriptedSubmission(this.config.script, requestId));
  };

  readonly status = (requestId: string): Promise<StatusOutcome> => {
    checkRequestId(requestId);
    return Promise.resolve(
      scriptedStatus(
        this.config.script,
        readScriptedId(requestId),
        requestId,
        this.clock(),
      ),
    );
  };

  readonly result = (requestId: string): Promise<ResultOutcome> => {
    checkRequestId(requestId);
    return Promise.resolve(
      scriptedResult(
        this.config.script,
        readScriptedId(requestId),
        requestId,
        this.clock(),
      ),
    );
  };

  readonly cancel = (requestId: string): Promise<CancelOutcome> => {
    checkRequestId(requestId);
    return Promise.resolve(scriptedCancel(this.config.script));
  };

  readonly dispose = (requestId: string): Promise<DisposeOutcome> => {
    checkRequestId(requestId);
    return Promise.resolve(scriptedDispose(this.config.script));
  };

  readonly acquire = (
    image: ProviderImage,
    expected: { readonly width: number; readonly height: number },
  ): Promise<AcquireOutcome> => {
    return Promise.resolve(this.generate(image, expected));
  };

  /** The scripted image, through the same validation as a downloaded one. */
  private generate(
    image: ProviderImage,
    expected: { readonly width: number; readonly height: number },
  ): AcquireOutcome {
    const job = image.url.startsWith(SCRIPTED_URL)
      ? readScriptedId(image.url.slice(SCRIPTED_URL.length))
      : undefined;
    if (job === undefined) {
      return { kind: 'refused' };
    }
    const bytes =
      this.config.script.image === 'valid'
        ? greyPng(job.width, job.height)
        : new Uint8Array([1, 2, 3]);
    return validateImage(bytes, 'image/png', expected);
  }
}
