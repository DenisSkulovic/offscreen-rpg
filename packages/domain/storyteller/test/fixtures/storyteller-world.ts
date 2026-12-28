// Storyteller's services on a database of its own, with the state its cases start from, made
// through those services.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createSkillService } from '@offscreen/agents/skills';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import {
  createStorytellerServices,
  type MutationResult,
  type PreparedBuiltinProfile,
  type ProfileContent,
  type ProfilePin,
} from '../../src/index.js';
import { skillSource } from './skills/skill-source.js';

export const OPERATOR = { operator: 'an-operator', sourceRef: null };

export const content = (
  body = 'Narrate plainly.',
  skillVersionIds: string[] = [],
): ProfileContent => ({
  name: 'Dry wit',
  description: 'A test profile',
  body,
  presentation: {},
  skillVersionIds,
});

/** The revision an accepted change ended with. */
export function revisionOf(result: MutationResult): string {
  assert.ok(
    result.status === 'applied' && result.revisionId !== null,
    JSON.stringify(result),
  );
  return result.revisionId;
}

export class StorytellerWorld {
  readonly services = createStorytellerServices();

  private constructor(readonly database: TestDatabase) {}

  static async open(): Promise<StorytellerWorld> {
    return new StorytellerWorld(await createTestDatabase());
  }

  get db() {
    return this.database.db;
  }

  close(): Promise<void> {
    return this.database.close();
  }

  async newProfile(
    owner: string,
    initial: ProfileContent = content(),
  ): Promise<ProfilePin> {
    const result = await this.services.creation.create(this.db, {
      actorId: owner,
      requestKey: randomUUID(),
      content: initial,
    });
    const revisionId = revisionOf(result);
    assert.ok(result.status === 'applied');
    return { profileId: result.profileId, revisionId };
  }

  /** Saves over the head `pin` names; answers the new head. */
  async saveOver(
    owner: string,
    pin: ProfilePin,
    next: ProfileContent,
  ): Promise<ProfilePin> {
    const saved = await this.services.changes.save(this.db, {
      actorId: owner,
      profileId: pin.profileId,
      requestKey: randomUUID(),
      expectedRevisionId: pin.revisionId,
      content: next,
    });
    return { profileId: pin.profileId, revisionId: revisionOf(saved) };
  }

  async share(
    owner: string,
    { profileId }: ProfilePin,
    targetUserId: string,
    role: 'OWNER' | 'EDITOR' | 'READER',
  ): Promise<void> {
    const result = await this.services.changes.setMember(this.db, {
      actorId: owner,
      profileId,
      requestKey: randomUUID(),
      targetUserId,
      role,
    });
    assert.equal(result.status, 'applied');
  }

  async archive(owner: string, { profileId }: ProfilePin): Promise<void> {
    const result = await this.services.changes.setArchived(this.db, {
      actorId: owner,
      profileId,
      requestKey: randomUUID(),
      isArchived: true,
    });
    assert.equal(result.status, 'applied');
  }

  async makePublic(owner: string, pin: ProfilePin): Promise<void> {
    const result = await this.services.changes.setVisibility(this.db, {
      actorId: owner,
      profileId: pin.profileId,
      requestKey: randomUUID(),
      isPublic: true,
      expectedRevisionId: pin.revisionId,
    });
    assert.equal(result.status, 'applied');
  }

  /** A stored skill version of this name. */
  async newSkill(name: string): Promise<string> {
    const published = await createSkillService().publish(
      this.db,
      skillSource(name),
      name,
    );
    assert.ok(published.status === 'published');
    return published.skillVersionId;
  }

  async publish(prepared: PreparedBuiltinProfile): Promise<ProfilePin> {
    const result = await this.services.builtins.publish(
      this.db,
      OPERATOR,
      prepared,
    );
    assert.ok(result.status === 'published', JSON.stringify(result));
    return { profileId: result.profileId, revisionId: result.revisionId };
  }

  select(actorId: string, pin: ProfilePin) {
    return this.db.transaction((tx) =>
      this.services.pins.requireSelectable(tx, actorId, pin),
    );
  }

  /**
   * Runs both at once with `first` ahead of `second` in line for the profile's root lock: a
   * session of the test holds it, and lets go once both are seen waiting.
   */
  async inLine<A, B>(
    { profileId }: ProfilePin,
    first: () => Promise<A>,
    second: () => Promise<B>,
  ): Promise<[A, B]> {
    const holder = await this.database.openClient('owner');
    try {
      await holder.query('begin');
      await holder.query(
        'select 1 from storyteller_profile where id = $1 for update',
        [profileId],
      );
      const ahead = first();
      await this.database.waitUntilBlocked(1);
      const behind = second();
      await this.database.waitUntilBlocked(2);
      await holder.query('commit');
      return await Promise.all([ahead, behind]);
    } finally {
      await holder.end();
    }
  }
}
