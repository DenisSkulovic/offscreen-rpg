import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { createStorytellerServices } from '@offscreen/storyteller';
import { AdmissionCaptureService } from './configuration/admission-capture.service.js';
import { ConfigurationChoiceService } from './configuration/configuration-choice.service.js';
import { ConfigurationRepository } from './configuration/configuration.repository.js';
import { ConfigurationService } from './configuration/configuration.service.js';
import { StoryCreationService } from './creating-a-story/story-creation.service.js';
import { MemberRepository } from './members/member.repository.js';
import { MembershipService } from './members/membership.service.js';
import { ReceiptRepository } from './receipts/receipt.repository.js';
import { RequestReceiptService } from './receipts/request-receipt.service.js';
import { StoryReadingService } from './story/story-reading.service.js';
import { StoryRepository } from './story/story.repository.js';

export interface StoryServices {
  readonly creation: StoryCreationService;
  readonly receipts: RequestReceiptService;
  readonly configurations: ConfigurationService;
  readonly captures: AdmissionCaptureService;
  readonly members: MembershipService;
  readonly stories: StoryReadingService;
}

/** Creates the services of Stories, once per process. */
export function createStoryServices(): StoryServices {
  const stories = new StoryRepository();
  const members = new MemberRepository();
  const configurations = new ConfigurationRepository();
  const storyteller = createStorytellerServices();
  const collections = createDocumentCollectionServices();
  const receipts = new RequestReceiptService(
    new ReceiptRepository(),
    stories,
    members,
  );
  const settings = new ConfigurationService(
    receipts,
    new ConfigurationChoiceService(storyteller.pins, collections.adoption),
    configurations,
    stories,
  );
  return {
    creation: new StoryCreationService(
      receipts,
      collections.managed,
      stories,
      settings,
    ),
    receipts,
    configurations: settings,
    captures: new AdmissionCaptureService(
      stories,
      configurations,
      storyteller.pins,
    ),
    members: new MembershipService(stories, members),
    stories: new StoryReadingService(stories),
  };
}
