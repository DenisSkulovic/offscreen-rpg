import { createTransactionWriteServices } from '@offscreen/document-collections';
import { createProfilePinServices } from '@offscreen/storyteller';
import type { Db } from '@offscreen/db';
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

/** What runs in a transaction, or on a client, that the caller holds. */
export interface StoryTransactionServices {
  readonly creation: Pick<StoryCreationService, 'createInTransaction'>;
  readonly receipts: Pick<RequestReceiptService, 'readCreation'>;
  readonly captures: AdmissionCaptureService;
  readonly members: Pick<MembershipService, 'requireCurrent' | 'readCurrent'>;
  readonly stories: StoryReadingService;
}

/** Stands where there is no database: nothing may open a transaction of its own. */
const NO_DATABASE: Pick<Db, 'transaction'> = {
  transaction: () =>
    Promise.reject(new Error("these services join the caller's transaction")),
};

/** Creates the services a consumer composes into its own transactions, once per process. */
export function createStoryTransactionServices(): StoryTransactionServices {
  return createStoryServices(NO_DATABASE);
}

/** Creates every Stories service over one database, once per process. */
export function createStoryServices(
  db: Pick<Db, 'transaction'>,
): StoryServices {
  const stories = new StoryRepository();
  const members = new MemberRepository();
  const configurations = new ConfigurationRepository();
  const storyteller = createProfilePinServices();
  const collections = createTransactionWriteServices();
  const receipts = new RequestReceiptService(
    new ReceiptRepository(),
    stories,
    members,
  );
  const settings = new ConfigurationService(
    db,
    receipts,
    new ConfigurationChoiceService(
      storyteller.defaultProfile,
      storyteller.selection,
      collections.adoption,
    ),
    configurations,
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
      storyteller.capturedRevisions,
    ),
    members: new MembershipService(db, stories, members),
    stories: new StoryReadingService(stories),
  };
}
