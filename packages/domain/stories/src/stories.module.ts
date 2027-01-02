import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { createStorytellerServices } from '@offscreen/storyteller';
import type { ProfilePinService } from '@offscreen/storyteller';
import { AdmissionCaptureService } from './configuration/admission-capture.service.js';
import { ConfigurationChoiceService } from './configuration/configuration-choice.service.js';
import { ConfigurationRepository } from './configuration/configuration.repository.js';
import { ConfigurationService } from './configuration/configuration.service.js';
import { StoryCreationService } from './creating-a-story/story-creation.service.js';
import { ErasureRepository } from './erasure/erasure.repository.js';
import { StoryErasureService } from './erasure/story-erasure.service.js';
import { MemberRepository } from './members/member.repository.js';
import { MembershipService } from './members/membership.service.js';
import { StoryNamingService } from './naming/story-naming.service.js';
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
  readonly naming: StoryNamingService;
  readonly stories: StoryReadingService;
  readonly erasure: StoryErasureService;
}

/**
 * Creates the services of Stories, once per process. A host that has Storyteller's pins gives
 * them, so that the process reads every pinned revision through one instance.
 */
export function createStoryServices(
  pins: ProfilePinService = createStorytellerServices().pins,
): StoryServices {
  const stories = new StoryRepository();
  const members = new MemberRepository();
  const configurations = new ConfigurationRepository();
  const collections = createDocumentCollectionServices();
  const receipts = new RequestReceiptService(
    new ReceiptRepository(),
    stories,
    members,
  );
  const settings = new ConfigurationService(
    receipts,
    new ConfigurationChoiceService(pins, collections.adoption),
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
    captures: new AdmissionCaptureService(stories, configurations, pins),
    members: new MembershipService(stories, members),
    naming: new StoryNamingService(stories, members),
    stories: new StoryReadingService(stories),
    erasure: new StoryErasureService(
      new ErasureRepository(),
      collections.adoption,
    ),
  };
}
