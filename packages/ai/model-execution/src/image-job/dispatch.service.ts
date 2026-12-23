import type { ImageGenerator } from '@offscreen/images';
import { END } from './image-job-step.rules.js';
import type { ImageJobRow, ImageJobStep } from './image-job.types.js';
import type { JobEndingService } from './job-ending.service.js';
import type { JobFundingService } from './job-funding.service.js';
import type { ImageSendGateService } from './send-gate.service.js';
import type { ImageSendService } from './send.service.js';

/** A job not yet accepted: its authorized attempt is sent once, through the gate. */
export class ImageJobDispatchService {
  constructor(
    private readonly funding: JobFundingService,
    private readonly ending: JobEndingService,
    private readonly gate: ImageSendGateService,
    private readonly sender: ImageSendService,
  ) {}

  async dispatch(
    row: ImageJobRow,
    generator: ImageGenerator | undefined,
    signal: AbortSignal,
  ): Promise<ImageJobStep> {
    if (row.submission !== 'unsent') {
      return this.ending.settleAndFail(row);
    }
    const attempt = await this.funding.findAttempt(row);
    if (attempt?.state !== 'authorized') {
      return this.ending.settleAndFail(row, 'no_attempt');
    }
    if (generator === undefined) {
      return this.sender.releaseUnsent(row, attempt, 'no_generator');
    }
    const wire = await this.gate.commit(row, attempt, generator);
    if (wire === 'refused') {
      return END;
    }
    return wire === 'taken'
      ? this.ending.settleAndFail(row)
      : this.sender.send(row, attempt, { generator, wire, signal });
  }
}
