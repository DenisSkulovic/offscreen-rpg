import type { Db } from '@offscreen/db';
import type { StoryServices } from '@offscreen/stories';
import { StepAdmissionRepository } from '../../src/steps/admission/step-admission.repository.js';
import type { AdmissionSettings } from '../../src/steps/admission/step-admission.rules.js';
import { StepAdmissionService } from '../../src/steps/admission/step-admission.service.js';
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
      skillVersionIds: [],
    },
    references: [],
  });

/** Admission over a real Spending, with the story lock granted and the capture given. */
export function admissionOver(
  db: Db,
  options: Parameters<typeof configOver>[1] & {
    records?: Partial<StepAdmissionRepository>;
    offer?: Partial<AdmissionSettings>;
    hidden?: boolean;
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
      lockForPlay: () => {
        done.push('locked');
        return options.hidden
          ? Promise.reject(new Refused({ refused: 'not_found' }))
          : Promise.resolve();
      },
    },
    Object.assign(new StepAdmissionRepository(() => NOW), options.records),
    spending,
    settings,
  );
  return { steps, spending, config, done, settings };
}
