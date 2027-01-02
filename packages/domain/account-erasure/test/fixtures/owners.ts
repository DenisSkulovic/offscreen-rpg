// Fakes of everything the two services ask, for their unit specs. Each call is written into one
// log, and a step can be made to fail by its name.

export type StepName =
  | 'list-stories'
  | 'leave-story'
  | 'erase-story'
  | 'leave-collections'
  | 'erase-collections'
  | 'erase-profiles';

export interface Options {
  /** The stories of each account. */
  readonly stories?: Readonly<Record<string, readonly string[]>>;
  /** Stories that nobody else is a member of. */
  readonly sole?: readonly string[];
  readonly throws?: StepName;
  /** The error of that step, a plain one where none is named. */
  readonly error?: Error;
}

export function owners(options: Options = {}) {
  const calls: string[] = [];
  const stories = new Map(
    Object.entries(options.stories ?? {}).map(([user, ids]) => [
      user,
      new Set(ids),
    ]),
  );
  const call = (name: StepName, about: string) => {
    calls.push(`${name} ${about}`);
    if (options.throws === name) {
      throw options.error ?? new Error(`secret ${about}`);
    }
  };
  const drop = (storyId: string) => {
    for (const ids of stories.values()) {
      ids.delete(storyId);
    }
  };
  return {
    calls,
    members: {
      listStoriesOf: async (_db: unknown, userId: string) => {
        call('list-stories', userId);
        return await Promise.resolve([...(stories.get(userId) ?? [])]);
      },
      leaveShared: async (
        _db: unknown,
        { storyId, userId }: { storyId: string; userId: string },
      ) => {
        call('leave-story', `${userId} ${storyId}`);
        if (options.sole?.includes(storyId) === true) {
          return await Promise.resolve({ kind: 'sole' as const });
        }
        stories.get(userId)?.delete(storyId);
        return { kind: 'left' as const };
      },
    },
    storyErasure: {
      erase: async (storyId: string) => {
        call('erase-story', storyId);
        drop(storyId);
        await Promise.resolve();
      },
    },
    collections: {
      leaveSharedCollections: async (
        _db: unknown,
        { userId }: { userId: string },
      ) => {
        call('leave-collections', userId);
        return await Promise.resolve({ left: 1, more: false, onlyMemberOf: 0 });
      },
    },
    ownCollections: {
      eraseOwnCollections: async (
        _db: unknown,
        { userId }: { userId: string },
        limit?: number,
      ): Promise<{
        kind: 'erased' | 'in_use';
        erased: number;
        more: boolean;
      }> => {
        call('erase-collections', `${userId} ${String(limit)}`);
        return await Promise.resolve({
          kind: 'erased',
          erased: 1,
          more: false,
        });
      },
    },
    profiles: {
      eraseAccount: async (_db: unknown, { userId }: { userId: string }) => {
        call('erase-profiles', userId);
        await Promise.resolve();
      },
    },
  };
}
