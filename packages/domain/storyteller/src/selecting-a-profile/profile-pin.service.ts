import { CompositeVersionedSkillSource } from '@mastra/core/workspace';
import type { MemoryCache } from '@offscreen/cache';
import type { Executor, Tx } from '@offscreen/db';
import { builtinRootId } from '../builtins/builtin-identity.rules.js';
import { toPresentation } from '../profiles/content.mapper.js';
import { bodySha256 } from '../profiles/profile-identity.rules.js';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import type { RevisionRepository } from '../profiles/revision.repository.js';
import { accessOf, decideSelection } from '../profiles/sharing.rules.js';
import type { CatalogueRepository } from '../reading-a-profile/catalogue.repository.js';
import {
  profilePinSchema,
  type ProfilePin,
} from '../schemas/storyteller.schema.js';
import { PostgresBlobStore } from '../skills/skill-blob-store.repository.js';
import { skillTreeSchema } from '../skills/skill-tree.schema.js';
import type { SkillRepository } from '../skills/skill.repository.js';
import {
  DEFAULT_BUILTIN_KEY,
  decideDefaultProfile,
  type DefaultProfileResult,
} from './default-profile.rules.js';

/** Frozen, because one object may answer many callers. */
export interface ProfileRevisionCapture {
  readonly profileId: string;
  readonly revisionId: string;
  readonly revision: number;
  readonly name: string;
  readonly description: string;
  readonly body: string;
  readonly bodySha256: string;
  readonly presentation: Readonly<Record<string, string>>;
  /** Exactly the skill versions of this revision, sorted. */
  readonly skillVersionIds: readonly string[];
}

export type SelectionResult =
  | { status: 'selectable'; pin: ProfilePin }
  | { status: 'copy-first' }
  | { status: 'not-available' };

/**
 * What a story uses of a profile, always on the caller's own transaction or
 * client. Reads of pinned revisions take no lock and check no profile ownership,
 * visibility or archive state: the consuming Story's own authorization governs
 * continued use (E1 §6). Stories owns the configuration write.
 */
export class ProfilePinService {
  constructor(
    private readonly profiles: Pick<ProfileRepository, 'lock' | 'findRole'>,
    private readonly revisions: Pick<
      RevisionRepository,
      | 'findExact'
      | 'findPinned'
      | 'findIdByNumber'
      | 'listNames'
      | 'listSkillIds'
    >,
    private readonly catalogue: Pick<CatalogueRepository, 'findBuiltinHead'>,
    private readonly skills: Pick<
      SkillRepository,
      'listByIds' | 'insertBlobs' | 'findBlobs'
    >,
    /** Absent when the cache is off (STL-52). */
    private readonly builtins?: MemoryCache<ProfileRevisionCapture>,
  ) {}

  /**
   * Inside the caller's transaction, root `FOR SHARE`, so archive or a role
   * change cannot interleave: the profile must be a built-in or one the selector
   * OWNS, not archived, and the pin must name one of its revisions. An editor,
   * reader or public reader gets `copy-first`; a profile the selector cannot
   * read at all is `not-available`, the same shape as a missing one. Existing
   * selections are never rechecked here.
   */
  async requireSelectable(
    tx: Tx,
    selectorId: string,
    pin: ProfilePin,
  ): Promise<SelectionResult> {
    const { profileId, revisionId } = profilePinSchema.parse(pin);
    const root = await this.profiles.lock(tx, profileId, 'share');
    if (!root) {
      return { status: 'not-available' };
    }
    const role = await this.profiles.findRole(tx, profileId, selectorId);
    const decision = decideSelection(accessOf(root, role));
    if (decision !== 'selectable') {
      return { status: decision };
    }
    if (!(await this.revisions.findExact(tx, profileId, revisionId))) {
      return { status: 'not-available' };
    }
    return { status: 'selectable', pin: { profileId, revisionId } };
  }

  /**
   * One exact immutable revision; no head fallback. A missing row, or a body
   * that no longer matches its digest, is an integrity failure. A built-in is
   * answered from memory when it can be. On a miss the caller's own transaction
   * reads it: waiting for another caller's read could hold every connection.
   */
  async readRevision(
    db: Executor,
    pin: ProfilePin,
  ): Promise<ProfileRevisionCapture> {
    const { profileId, revisionId } = profilePinSchema.parse(pin);
    const key = `storyteller:revision:v1:${revisionId}:${profileId}`;
    const kept = this.builtins?.find(key);
    if (kept) {
      return kept;
    }
    const startedAt = performance.now();
    const row = await this.revisions.findPinned(db, profileId, revisionId);
    if (!row) {
      throw new Error('profile revision missing');
    }
    if (bodySha256(row.body) !== row.bodySha256) {
      throw new Error('profile revision body does not match its digest');
    }
    const capture = Object.freeze({
      profileId,
      revisionId,
      revision: row.revision,
      name: row.name,
      description: row.description,
      body: row.body,
      bodySha256: row.bodySha256,
      presentation: Object.freeze(toPresentation(row.presentation)),
      skillVersionIds: Object.freeze(
        await this.revisions.listSkillIds(db, row.id),
      ),
    });
    if (row.kind === 'builtin') {
      this.builtins?.keep(key, capture, startedAt);
    }
    return capture;
  }

  /** STL-46, STL-33: the name of each revision by its id, in one read; a missing one is an integrity failure. */
  async readNames(
    db: Executor,
    revisionIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    const wanted = [...new Set(revisionIds)];
    const rows = await this.revisions.listNames(db, wanted);
    if (rows.length !== wanted.length) {
      throw new Error('profile revision missing');
    }
    return new Map(rows.map(({ id, name }) => [id, name]));
  }

  /** STL-5: the pin of one revision number, or `undefined` when there is none. */
  async findPin(
    db: Executor,
    input: { profileId: string; revision: number },
  ): Promise<ProfilePin | undefined> {
    const revisionId = await this.revisions.findIdByNumber(
      db,
      input.profileId,
      input.revision,
    );
    return revisionId === undefined
      ? undefined
      : { profileId: input.profileId, revisionId };
  }

  /**
   * The default selection: the active `novelist` head. Advisory: selecting the
   * returned pin authorizes again.
   */
  async findDefault(db: Executor): Promise<DefaultProfileResult> {
    const row = await this.catalogue.findBuiltinHead(
      db,
      builtinRootId(DEFAULT_BUILTIN_KEY),
      DEFAULT_BUILTIN_KEY,
    );
    return decideDefaultProfile(row);
  }

  /**
   * A skill source over exactly these versions and nothing else (PD-7). Each
   * version is mounted under its skill name. A missing id, or two versions with
   * one name, is an integrity failure, never a silent subset.
   */
  async openSkills(
    db: Executor,
    skillVersionIds: readonly string[],
  ): Promise<CompositeVersionedSkillSource> {
    const wanted = [...new Set(skillVersionIds)];
    const rows = await this.skills.listByIds(db, wanted);
    if (rows.length !== wanted.length) {
      throw new Error('skill version missing');
    }
    const names = new Set(rows.map((row) => row.name));
    if (names.size !== rows.length) {
      throw new Error('two skill versions share one skill name');
    }
    const entries = rows
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .map((row) => ({
        dirName: row.name,
        tree: skillTreeSchema.parse(row.tree),
        versionCreatedAt: new Date(row.createdAt),
      }));
    return new CompositeVersionedSkillSource(
      entries,
      new PostgresBlobStore(db, this.skills),
    );
  }
}
