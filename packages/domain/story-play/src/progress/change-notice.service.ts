import { bestEffort } from '../inspection/index.js';

/** Tells the open readers of a story to read it again; a lost notice is only a lost hint to do so (SP-180). */
export class ChangeNoticeService {
  constructor(
    private readonly notify: (storyId: string) => void | Promise<void>,
  ) {}

  /** For a participant's own command: a notice that fails is logged. */
  async announce(storyId: string): Promise<void> {
    try {
      await this.notify(storyId);
    } catch (error) {
      console.error(`story play: story ${storyId} was not announced`, error);
    }
  }

  /** For a publication, which has a report of its own: a notice that fails leaves no trace. */
  async announceSilently(storyId: string): Promise<void> {
    await bestEffort(() => this.notify(storyId));
  }
}
