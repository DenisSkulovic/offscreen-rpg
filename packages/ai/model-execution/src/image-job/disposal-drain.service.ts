import type { ObjectStorage } from '@offscreen/object-storage';
import type { ImageJobDisposalRepository } from './disposal.repository.js';
import { toImageObjectKey } from './image-job-policy.rules.js';
import type {
  ImageGenerators,
  ImageJobDisposalRow,
} from './image-job.types.js';

/** Works the disposal queue until the stored images and the providers' copies are gone. */
export class ImageDisposalDrainService {
  constructor(
    private readonly disposals: ImageJobDisposalRepository,
    private readonly generators: ImageGenerators,
    private readonly storage: ObjectStorage,
  ) {}

  /**
   * MEX-48: the disposals longest waiting first, up to `rows`, for at most `budgetMs`. Each attempt
   * is recorded before it starts, and an entry is removed only while that record is still its last
   * attempt (MEX-49). Only the id and a fixed label are logged.
   */
  async drain(
    limits: { readonly rows: number; readonly budgetMs: number },
    signal: AbortSignal,
  ): Promise<void> {
    const end = Date.now() + limits.budgetMs;
    const until = AbortSignal.any([
      signal,
      AbortSignal.timeout(limits.budgetMs),
    ]);
    for (const row of await this.disposals.listWaiting(limits.rows)) {
      if (until.aborted || Date.now() >= end) {
        return;
      }
      await this.attempt(row, until);
    }
  }

  private async attempt(
    row: ImageJobDisposalRow,
    signal: AbortSignal,
  ): Promise<void> {
    const attemptedAt = await this.disposals.recordAttempt(row.id);
    if (attemptedAt === undefined) {
      return;
    }
    const outcome = await this.dispose(row, signal);
    if (outcome === 'done') {
      await this.disposals.remove(row.id, attemptedAt);
    } else {
      console.error(
        `image job: disposal ${row.id} is not finished: ${outcome}`,
      );
    }
  }

  /** Why a disposal is not finished, as a fixed label; `done` when the image is deleted and the provider confirmed. */
  private async dispose(
    row: ImageJobDisposalRow,
    signal: AbortSignal,
  ): Promise<string> {
    try {
      await this.storage.delete(toImageObjectKey(row.id), signal);
    } catch {
      return 'storage_unavailable';
    }
    const generator = this.generators[row.route];
    if (generator === undefined) {
      return 'no_generator';
    }
    try {
      const { kind } = await generator.dispose(row.requestId, { signal });
      return kind === 'disposed' || kind === 'not_found' ? 'done' : kind;
    } catch {
      return 'provider_error';
    }
  }
}
