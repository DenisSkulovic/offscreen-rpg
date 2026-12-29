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
  /** A story whose setup 1 is published with these documents and waits for its participant. */
  setUpStory(
    owner: Player,
    documents: Readonly<Record<string, string>>,
  ): Promise<{ storyId: string }>;
  /** The maximum the story view shows for the next step. */
  maximumFor(actor: Player, storyId: string): Promise<string>;
  rows(sql: string): Promise<readonly Record<string, unknown>[]>;
  cleanup(): Promise<void>;
}

/** The package's fixture: its harness, and the script of a setup. */
type Provisioned = Omit<StoryPlayHarness, 'setUpStory'> &
  Readonly<{
    exec(sql: string, parameters: readonly unknown[]): Promise<unknown>;
    storyteller(steps: unknown): unknown;
    runAttempt(attemptId: string, storyteller: unknown): Promise<unknown>;
  }>;

type Fixture = Readonly<{
  provision: () => Promise<Provisioned>;
  settingUp: (documents: Readonly<Record<string, string>>) => unknown;
}>;

const isFixture = (loaded: unknown): loaded is Fixture =>
  typeof loaded === 'object' &&
  loaded !== null &&
  'provision' in loaded &&
  'settingUp' in loaded;

/**
 * A start still writes setup and passage together, so its step is turned into setup 1 before it
 * is run, as the package's own setup cases do.
 */
async function setUpStory(
  fixture: Fixture,
  harness: Provisioned,
  owner: Player,
  documents: Readonly<Record<string, string>>,
) {
  const { storyId } = await harness.startedStory(owner, 0);
  await harness.exec(
    `update story_step set kind = 'setup', setup_number = 1 where story_id = $1`,
    [storyId],
  );
  await harness.runAttempt(
    harness.started.at(-1) ?? '',
    harness.storyteller(fixture.settingUp(documents)),
  );
  return { storyId };
}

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
  const harness = await loaded.provision();
  return Object.assign(harness, {
    setUpStory: (owner: Player, documents: Readonly<Record<string, string>>) =>
      setUpStory(loaded, harness, owner, documents),
  });
}
