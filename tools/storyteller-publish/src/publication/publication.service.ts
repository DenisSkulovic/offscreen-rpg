import type { Database, Db } from '@offscreen/db';
import type { BuiltinPublishingService } from '@offscreen/storyteller';
import type { ReleaseTreeService } from '../release-tree/release-tree.service.js';
import type { ValidatedProfile } from '../release-tree/release-tree.types.js';
import {
  availabilityOutcome,
  releaseRefusal,
  settledOutcome,
  unexpected,
  unknownOutcome,
  type Outcome,
  type Readback,
} from './outcome.mapper.js';

/** What Storyteller does for the operator, each on the operator's database. */
export type BuiltinOperations = Pick<
  BuiltinPublishingService,
  'publish' | 'readRelease' | 'setArchived'
>;

/** The operator's database, or why its settings are refused (names only). */
export type OpenedDatabase =
  | { ok: true; database: Pick<Database, 'db' | 'close'> }
  | { ok: false; refusal: string };

/** Whether every key settled; a refusal is the text to print as an error. */
export interface PublicationResult {
  settled: boolean;
  refusal?: string;
}

/** Who publishes, and from which source revision. */
interface PublicationContext {
  operator: string;
  sourceRef: string | null;
}

/** Publishes, archives and restores built-ins on the operator's database. */
export class PublicationService {
  constructor(
    private readonly releaseTree: Pick<ReleaseTreeService, 'read'>,
    private readonly builtins: BuiltinOperations,
    private readonly openDatabase: () => OpenedDatabase,
    private readonly report: (line: string) => void,
  ) {}

  /** The tree is proven before a database setting is read. */
  async publish(
    dir: string,
    context: PublicationContext,
  ): Promise<PublicationResult> {
    const tree = await this.releaseTree.read(dir);
    if (!tree.ok) {
      return { settled: false, refusal: releaseRefusal(tree.error) };
    }
    return this.onDatabase((db) =>
      this.publishEach(db, context, tree.profiles),
    );
  }

  archive(key: string, operator: string): Promise<PublicationResult> {
    return this.setArchived(key, operator, true);
  }

  restore(key: string, operator: string): Promise<PublicationResult> {
    return this.setArchived(key, operator, false);
  }

  /** An uncertain outcome is reported, never replayed. */
  private setArchived(
    key: string,
    operator: string,
    archived: boolean,
  ): Promise<PublicationResult> {
    return this.onDatabase(async (db) => {
      const result = await this.builtins.setArchived(db, key, archived);
      return this.print(availabilityOutcome(key, operator, result));
    });
  }

  private async onDatabase(
    work: (db: Db) => Promise<boolean>,
  ): Promise<PublicationResult> {
    const opened = this.openDatabase();
    if (!opened.ok) {
      return { settled: false, refusal: opened.refusal };
    }
    try {
      return { settled: await work(opened.database.db) };
    } finally {
      await opened.database.close();
    }
  }

  /** In order, each reported as it settles; one failure never stops the others. */
  private async publishEach(
    db: Db,
    context: PublicationContext,
    profiles: ValidatedProfile[],
  ): Promise<boolean> {
    let settled = true;
    for (const profile of profiles) {
      const ok = this.print(await this.publishProfile(db, context, profile));
      settled &&= ok;
    }
    return settled;
  }

  /**
   * An unknown outcome is resolved only by an exact primary read of key,
   * sequence and manifest digest; it is never retried under another identity.
   */
  private async publishProfile(
    db: Db,
    context: PublicationContext,
    profile: ValidatedProfile,
  ): Promise<Outcome> {
    const key = profile.manifest.key;
    let outcome;
    try {
      outcome = await this.builtins.publish(db, context, profile);
    } catch (error) {
      return unexpected(key, error);
    }
    if (outcome.status !== 'unknown') {
      return settledOutcome(key, outcome);
    }
    const readback = await this.readBack(db, profile);
    return unknownOutcome(key, outcome.failure, readback);
  }

  private async readBack(db: Db, profile: ValidatedProfile): Promise<Readback> {
    try {
      const release = await this.builtins.readRelease(
        db,
        profile.manifest.key,
        profile.manifest.sourceSequence,
      );
      if (release === undefined) {
        return 'absent';
      }
      return release.manifestDigest === profile.manifestDigest
        ? 'match'
        : 'mismatch';
    } catch {
      return 'failed';
    }
  }

  private print(outcome: Outcome): boolean {
    this.report(outcome.line);
    return outcome.ok;
  }
}
