// Story Play's own database fixture, which makes a story as its participants would. It is a test
// source of that package, so nothing may import it: it is compiled there and loaded by its path,
// as `apps/web/e2e` does. The interface below names the part of it that is used here.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { Database } from '@offscreen/db';
import type { StoryPlay } from '@offscreen/story-play';

const PACKAGE = new URL(
  '../../../../packages/domain/story-play/',
  import.meta.url,
);
const COMPILED = new URL('build/test/fixtures/harness.js', PACKAGE).href;

export type Player = Readonly<{ userId: string }>;

export interface StoryPlayHarness {
  readonly services: StoryPlay;
  readonly db: Database['db'];
  /** Attempt ids whose execution was asked for, in order. */
  readonly started: readonly string[];
  readonly policy: { readonly opening: { readonly scripted: { cap: string } } };
  participant(): Promise<Player>;
  addMember(
    storyId: string,
    owner: Player,
    capabilities: readonly ('read' | 'play')[],
  ): Promise<Player>;
  removeMember(storyId: string, owner: Player, member: Player): Promise<void>;
  /** A story already at passage `passages`. */
  startedStory(owner: Player, passages: number): Promise<{ storyId: string }>;
  /** The maximum the story view shows for the next step. */
  maximumFor(actor: Player, storyId: string): Promise<string>;
  rows(sql: string): Promise<readonly Record<string, unknown>[]>;
  cleanup(): Promise<void>;
}

type Fixture = Readonly<{ provision: () => Promise<StoryPlayHarness> }>;

const isFixture = (loaded: unknown): loaded is Fixture =>
  typeof loaded === 'object' && loaded !== null && 'provision' in loaded;

/** Compiles the fixture and provisions a database of its own. */
export async function provisionStoryPlay(): Promise<StoryPlayHarness> {
  await promisify(execFile)(
    'pnpm',
    ['exec', 'tsc', '-p', 'tsconfig.test.json'],
    { cwd: fileURLToPath(PACKAGE) },
  );
  const loaded: unknown = await import(COMPILED);
  if (!isFixture(loaded)) {
    throw new Error('the Story Play fixture has no provision()');
  }
  return loaded.provision();
}
