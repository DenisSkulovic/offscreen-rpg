import type { LibraryService } from '../library/library.service.js';
import type { SpendingService } from '../spending/spending.service.js';
import type { WriterModel, WriterModels } from '../story/writer-model.types.js';
import {
  composeMaterial,
  DESCRIPTION_INSTRUCTIONS,
  toCallDeadline,
  toIllustrationPrompt,
} from './illustration-description.rules.js';
import type {
  DescriptionCall,
  PassageDescriber,
  SceneToDescribe,
} from './passage-illustration/illustration.types.js';

/** The description of a passage's scene, from which its picture is drawn (SP-350 to SP-354). */
export class IllustrationDescriptionService implements PassageDescriber {
  constructor(
    private readonly library: Pick<LibraryService, 'readAroundPassage'>,
    private readonly spending: Pick<SpendingService, 'callModel'>,
    private readonly models: WriterModels,
    private readonly clock: () => Date,
  ) {}

  /**
   * What the generator is asked, or none when no description can be had. Throws while the call's
   * result is open: the submission is tried again, and the call is then answered from its record.
   */
  async describe(
    scene: SceneToDescribe,
    call: DescriptionCall,
    signal: AbortSignal,
  ): Promise<string | undefined> {
    const model = this.requireModel(scene.mode);
    const documents = await this.library.readAroundPassage(
      scene.storyId,
      scene.passage,
    );
    const material = composeMaterial({ ...scene, documents });
    const result = await this.askModel(model, {
      scene,
      material,
      call,
      signal,
    });
    // A stop from outside says nothing of the description, and no image can be sent any more.
    signal.throwIfAborted();
    if (result.kind === 'accepted') {
      return toIllustrationPrompt(result.resultText);
    }
    if (result.kind === 'failed') {
      return undefined;
    }
    throw new Error(`the description of a scene is ${result.kind}`);
  }

  private requireModel(mode: SceneToDescribe['mode']): WriterModel {
    const model = this.models[mode];
    if (model === undefined) {
      throw new Error(`this Worker has no ${mode} route`);
    }
    return model;
  }

  /** The operation's one model call: every try is the same call (MEX-1). */
  private askModel(
    model: WriterModel,
    {
      scene,
      material,
      call,
      signal,
    }: {
      readonly scene: SceneToDescribe;
      readonly material: string;
      readonly call: DescriptionCall;
      readonly signal: AbortSignal;
    },
  ) {
    const asked = {
      instructions: DESCRIPTION_INSTRUCTIONS,
      messages: [{ role: 'user' as const, content: material }],
    };
    return this.spending.callModel(
      {
        storyId: scene.storyId,
        operationId: call.operationId,
        executionRef: call.execution,
      },
      model.steps,
      {
        ordinal: 1,
        admit: scene.admit,
        route: model.route,
        quote: model.quote,
        prices: model.prices,
        inputText: JSON.stringify(asked),
        deadline: toCallDeadline(this.clock(), call.deadline),
        request: {
          ...asked,
          maxOutputTokens: model.maxOutputTokens,
          abortSignal: signal,
        },
        traceAttributes: { 'offscreen.story.id': scene.storyId },
      },
    );
  }
}
