import type { Db } from '@offscreen/db';
import type { StoryServices } from '@offscreen/stories';
import { ToolCallRepository } from '../../src/tool-calls/tool-call.repository.js';
import { TurnRecordService } from '../../src/tool-calls/turn-record.service.js';
import { StorySettingRepository } from '../../src/story/story-setting.repository.js';
import { StepAdmissionRepository } from '../../src/steps/admission/step-admission.repository.js';
import type { AdmissionSettings } from '../../src/steps/admission/step-admission.rules.js';
import { StepAdmissionService } from '../../src/steps/admission/step-admission.service.js';
import type { Mode } from '../../src/story/story-play.types.js';
import { Refused } from '../../src/story/story-play.errors.js';
import { configOver, spendingOver } from './illustration-config.js';
import { NOW, STORY } from './illustration-fixtures.js';

export type Capture = Awaited<
  ReturnType<StoryServices['captures']['readForAdmission']>
>;

export const captureAnswer = (): Promise<Capture> =>
  Promise.resolve({
    storyId: STORY,
    libraryId: STORY,
    configurationRevision: 1,
    direction: 'A lamp',
    storytellerPrompt: null,
    profile: {
      profileId: STORY,
      revisionId: STORY,
      revision: 1,
      body: 'Narrate plainly.',
      skillVersionIds: [],
    },
    references: [],
  });

/** Admission over a real Spending, with the story lock granted and the capture given. */
export function admissionOver(
  db: Db,
  options: Parameters<typeof configOver>[1] & {
    records?: Partial<StepAdmissionRepository>;
    /** Where the case stubs the attempt's row, which the turn is opened for. */
    turns?: Pick<TurnRecordService, 'open'>;
    offer?: Partial<AdmissionSettings>;
    hidden?: boolean;
    /** The story's recorded mode, where the case does not script its row. */
    mode?: Mode;
  } = {},
  serviceClass: typeof StepAdmissionService = StepAdmissionService,
) {
  const { config } = configOver(db, options);
  const spending = spendingOver(config);
  const done: string[] = [];
  const settings: AdmissionSettings = {
    policy: config.policy,
    routes: config.routes,
    modes: config.modes,
    deployment: config.deployment,
    ...options.offer,
  };
  const steps = new serviceClass(
    {
      lockStory: () => Promise.resolve(undefined),
      readConfiguration: () => captureAnswer(),
      findSetting: (tx, storyId) =>
        new StorySettingRepository().findSetting(tx, storyId),
      readMode: (tx, storyId) =>
        options.mode
          ? Promise.resolve(options.mode)
          : new StorySettingRepository().readMode(tx, storyId),
      lockForPlay: () => {
        done.push('locked');
        return options.hidden
          ? Promise.reject(new Refused({ refused: 'not_found' }))
          : Promise.resolve();
      },
    },
    Object.assign(new StepAdmissionRepository(() => NOW), options.records),
    options.turns ?? new TurnRecordService(new ToolCallRepository(db)),
    spending,
    settings,
  );
  return { steps, spending, config, done, settings };
}
