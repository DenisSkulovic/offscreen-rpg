import type { Db } from '@offscreen/db';
import type { BuiltinReleaseRepository } from './builtin-release.repository.js';
import type { BuiltinReleasePin } from './builtin.types.js';

/** Reads the recorded releases of the built-ins; archive state is ignored. */
export class BuiltinReleaseService {
  constructor(
    private readonly db: Db,
    private readonly releases: Pick<BuiltinReleaseRepository, 'findByKey'>,
  ) {}

  /** The release recorded for a key and sequence, whatever its digest. */
  read(key: string, sourceSequence: number) {
    return this.releases.findByKey(this.db, key, sourceSequence);
  }

  /** Exact release lookup: the pin only under the same manifest digest. */
  async resolve(input: {
    key: string;
    sourceSequence: number;
    digest: string;
  }): Promise<BuiltinReleasePin | undefined> {
    const row = await this.read(input.key, input.sourceSequence);
    return row?.manifestDigest === input.digest
      ? { profileId: row.profileId, revisionId: row.revisionId }
      : undefined;
  }
}
