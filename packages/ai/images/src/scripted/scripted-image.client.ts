import { randomUUID } from 'node:crypto';
import { validateImage } from '../image-job/image-format.rules.js';
import type {
  AcquireOutcome,
  CancelOutcome,
  DisposeOutcome,
  ImageProviderClient,
  PreparedImageJob,
  ProviderImage,
  ResultOutcome,
  ScriptedGeneratorConfig,
  StatusOutcome,
  SubmitOutcome,
} from '../image-job/image-generator.types.js';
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

/** The provider that reaches no network: the live lifecycle answered from a script (PIX-15). */
export class ScriptedImageClient implements ImageProviderClient {
  constructor(
    private readonly script: ScriptedGeneratorConfig['script'],
    /** Milliseconds since the epoch. */
    private readonly clock: () => number,
  ) {}

  submit(job: PreparedImageJob): Promise<SubmitOutcome> {
    const requestId = `scripted-${String(this.clock())}-${String(job.width)}x${String(job.height)}-${randomUUID()}`;
    return Promise.resolve(scriptedSubmission(this.script, requestId));
  }

  status(requestId: string): Promise<StatusOutcome> {
    return Promise.resolve(
      scriptedStatus(
        this.script,
        readScriptedId(requestId),
        requestId,
        this.clock(),
      ),
    );
  }

  result(requestId: string): Promise<ResultOutcome> {
    return Promise.resolve(
      scriptedResult(
        this.script,
        readScriptedId(requestId),
        requestId,
        this.clock(),
      ),
    );
  }

  cancel(): Promise<CancelOutcome> {
    return Promise.resolve(scriptedCancel(this.script));
  }

  dispose(): Promise<DisposeOutcome> {
    return Promise.resolve(scriptedDispose(this.script));
  }

  /** The scripted image, through the same validation as a downloaded one. */
  acquire(
    image: ProviderImage,
    expected: { readonly width: number; readonly height: number },
  ): Promise<AcquireOutcome> {
    const job = image.url.startsWith(SCRIPTED_URL)
      ? readScriptedId(image.url.slice(SCRIPTED_URL.length))
      : undefined;
    if (job === undefined) {
      return Promise.resolve({ kind: 'refused' });
    }
    const bytes =
      this.script.image === 'valid'
        ? greyPng(job.width, job.height)
        : new Uint8Array([1, 2, 3]);
    return Promise.resolve(validateImage(bytes, 'image/png', expected));
  }
}
