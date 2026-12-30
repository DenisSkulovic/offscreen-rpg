// Go: lands on one place, ready to use, as a signed-in reader. What a case does not give is arranged.
import { expect, type Page } from '@playwright/test';
import { archiveScreen } from '../screens/archive.screen';
import { journalScreen } from '../screens/journal.screen';
import { membershipScreen } from '../screens/membership.screen';
import { newStoryScreen } from '../screens/new-story.screen';
import { startedStoryScreen } from '../screens/started-story.screen';
import { storyScreen } from '../screens/story.screen';
import {
  arrangeSetUpStory,
  arrangeStory,
  PREMISE,
  type ArrangedStory,
  type StoryOptions,
} from './stories';
import type { Person } from './people';

export interface ToStory extends StoryOptions {
  /** A story the case arranged itself. */
  readonly story?: ArrangedStory;
}

/** Waits until the loaded page answers clicks: React marks an element it has taken over. */
async function untilAnswering(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const main = document.querySelector('main');
    return main && Object.keys(main).some((key) => key.startsWith('__react'));
  });
}

export async function openPage(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await untilAnswering(page);
}

export class Go {
  constructor(
    private readonly page: Page,
    private readonly reader: Person,
  ) {}

  async toHome() {
    await openPage(this.page, '/home');
  }

  async toMyStories() {
    await openPage(this.page, '/stories');
  }

  async toAccountSettings() {
    await this.toPage('/account', 'Account');
  }

  /** Where only an operator may go. */
  async toControl() {
    await openPage(this.page, '/control');
  }

  async toMembership() {
    await this.toPage('/account/billing', 'Membership');
    return membershipScreen(this.page);
  }

  /** The membership page, where a link of the payment service led back to. */
  async backAtMembership() {
    await this.page.waitForURL('**/account/billing?*');
    await untilAnswering(this.page);
    return membershipScreen(this.page);
  }

  /** The form, filled in so that the story can begin. */
  async toNewStory(options: { premise?: string } = {}) {
    const screen = await this.toFilledNewStory(options);
    // Enabled once the server has said that a start is offered.
    await expect(screen.begin).toBeEnabled();
    return screen;
  }

  /** New Story, scripted and filled in, whether or not a story can be begun. */
  async toFilledNewStory({ premise = PREMISE }: { premise?: string } = {}) {
    await openPage(this.page, '/stories/new');
    const screen = newStoryScreen(this.page);
    await screen.scripted.check();
    await screen.premise.fill(premise);
    return screen;
  }

  /** The current passage of a story. */
  async toStory(options: ToStory = {}) {
    const story = await this.arrange(options);
    await openPage(this.page, `/stories/${story.storyId}`);
    const screen = storyScreen(this.page);
    await expect(screen.passage).toBeVisible();
    return { ...screen, story };
  }

  /** A story that is set up and waits for its first passage. */
  async toSetUpStory() {
    const storyId = await arrangeSetUpStory(this.reader);
    await openPage(this.page, `/stories/${storyId}`);
    const screen = storyScreen(this.page);
    await expect(screen.prompt).toBeVisible();
    return { ...screen, storyId };
  }

  async toJournal(options: ToStory = {}) {
    const story = await this.arrange(options);
    await openPage(this.page, `/stories/${story.storyId}/history`);
    const screen = journalScreen(this.page);
    await expect(screen.entry(1)).toBeVisible();
    return { ...screen, story };
  }

  async toArchive(options: ToStory = {}) {
    const story = await this.arrange(options);
    await openPage(this.page, `/stories/${story.storyId}/archive`);
    const screen = archiveScreen(this.page);
    await expect(screen.documents.first()).toBeVisible();
    return { ...screen, story };
  }

  /** The page a person waits on after starting a story, once it offers the story. */
  async toStartedStory(options: ToStory = {}) {
    const story = await this.arrange(options);
    await openPage(this.page, `/stories/starts/${story.startKey}`);
    const screen = startedStoryScreen(this.page);
    await expect(screen.open).toBeVisible();
    return { ...screen, story };
  }

  private async toPage(path: string, heading: string) {
    await openPage(this.page, path);
    await expect(
      this.page.getByRole('heading', { name: heading, level: 1 }),
    ).toBeVisible();
  }

  private async arrange({ story, ...options }: ToStory) {
    return story ?? (await arrangeStory(this.reader, options));
  }
}
