import { decidePollMs } from './image-job-policy.rules.js';
import { END } from './image-job-step.rules.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type {
  ImageGenerators,
  ImageJobRow,
  ImageJobStep,
} from './image-job.types.js';
import type { ImageJobAuthorizationService } from './authorization.service.js';
import type { ImageJobDispatchService } from './dispatch.service.js';

/** The first two steps of a job (MEX-30): authorizing it and sending it at most once. */
export class ImageJobSubmissionService {
  constructor(
    private readonly jobs: ImageJobRepository,
    private readonly authorization: ImageJobAuthorizationService,
    private readonly dispatch: ImageJobDispatchService,
    private readonly generators: ImageGenerators,
  ) {}

  /** Reserves, then authorizes under the consumer's lock; a refusal spends nothing. */
  async authorize(jobId: string): Promise<ImageJobStep> {
    const row = await this.jobs.find(jobId);
    return row === undefined ? END : this.authorization.authorize(row);
  }

  /** MEX-35: the one submission of a job; anything not provably unsent costs its quote. */
  async submit(jobId: string, signal: AbortSignal): Promise<ImageJobStep> {
    const row = await this.jobs.find(jobId);
    if (row?.state !== 'pending') {
      return END;
    }
    return row.submission === 'accepted'
      ? this.poll(row)
      : this.dispatch.dispatch(row, this.generators[row.route], signal);
  }

  private poll(row: ImageJobRow): ImageJobStep {
    return { next: 'poll', pollMs: decidePollMs(this.generators[row.route]) };
  }
}
