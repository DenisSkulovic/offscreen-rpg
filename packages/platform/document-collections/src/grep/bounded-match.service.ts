import { Worker } from 'node:worker_threads';
import path from 'node:path';
import {
  BoundedMatcher,
  type BoundedMatchOptions,
} from './bounded-matcher.state.js';
import type { MatchPermitService } from './match-permit.service.js';

const RESOURCE_LIMITS = Object.freeze({
  maxOldGenerationSizeMb: 64,
  maxYoungGenerationSizeMb: 16,
  stackSizeMb: 4,
});

/** Opens the matcher of one grep operation: acquires a permit, then starts one worker. */
export class BoundedMatchService {
  constructor(private readonly permits: MatchPermitService) {}

  async boundedMatch(options: BoundedMatchOptions): Promise<BoundedMatcher> {
    const { source, flags, deadlineAt, signal } = options;
    new RegExp(source, flags); // an invalid pattern is the caller's error, before any permit or thread
    await this.permits.acquire(deadlineAt, signal);
    const release = () => {
      this.permits.release();
    };
    let worker: Worker;
    try {
      worker = new Worker(path.join(__dirname, 'match-worker.entry.js'), {
        resourceLimits: RESOURCE_LIMITS,
      });
    } catch (error) {
      release();
      throw error;
    }
    return new BoundedMatcher(worker, options, release);
  }
}
