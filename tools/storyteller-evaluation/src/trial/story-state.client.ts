import { requireAnswer, toModelFacts } from './trial.rules.js';
import { PERSON } from './trial.types.js';
import type {
  DocumentText,
  ModelFacts,
  StoryState,
  TrialStory,
} from './trial.types.js';

/** Reads of the story of one trial, through what Story Play offers a participant and a developer. */
export class StoryStateClient {
  constructor(
    private readonly story: Pick<
      TrialStory,
      'reading' | 'library' | 'inspection'
    >,
  ) {}

  /** The Story Prompt as the story keeps it, until it begins (EVL-21). */
  async readPrompt(storyId: string): Promise<string> {
    const { current } = requireAnswer(
      'readPrompts',
      await this.story.reading.readPrompts(PERSON, storyId),
    );
    return current.prompt;
  }

  /** Why the latest step ended as failed, if it did. */
  async readFailure(storyId: string): Promise<string | undefined> {
    const { continuation } = requireAnswer(
      'readStory',
      await this.story.reading.readStory(PERSON, storyId),
    );
    if (continuation?.state === 'writing') {
      throw new Error('the Workflow ended before its step did');
    }
    return continuation?.reason;
  }

  /** The passage and the Library as of it; a story without a passage is at its setup (EVL-11). */
  async readState(storyId: string): Promise<StoryState> {
    const { passage } = requireAnswer(
      'readStory',
      await this.story.reading.readStory(PERSON, storyId),
    );
    const library = await this.readLibrary(storyId, passage?.number ?? 0);
    return {
      ...(passage && {
        passage: {
          text: passage.text,
          options: passage.options.map(({ label }) => label),
          ends: passage.ends === true,
        },
      }),
      library,
    };
  }

  /** Every document as of a passage, with its text. */
  async readLibrary(storyId: string, passage: number): Promise<DocumentText[]> {
    const { library } = this.story;
    const documents: DocumentText[] = [];
    let cursor: string | undefined;
    do {
      const page = requireAnswer(
        'listForParticipant',
        await library.listForParticipant(PERSON, {
          storyId,
          passage,
          ...(cursor !== undefined && { cursor }),
        }),
      );
      for (const { documentId, path } of page.items) {
        const at = { storyId, passage, documentId };
        const { text } = requireAnswer(
          'readForParticipant',
          await library.readForParticipant(PERSON, at),
        );
        documents.push({ path, text });
      }
      cursor = page.next;
    } while (cursor !== undefined);
    return documents;
  }

  /** What the inspection says of the model calls of the story (EVL-32). */
  async readFacts(storyId: string): Promise<ModelFacts> {
    const steps = requireAnswer(
      'listSteps',
      await this.story.inspection.listSteps(PERSON, storyId),
    );
    return toModelFacts(steps);
  }
}
