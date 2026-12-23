import { createTransactionWriteServices } from '@offscreen/document-collections';
import { createProfilePinServices } from '@offscreen/storyteller';
import type { Db } from '@offscreen/db';
import { ConfigurationCaptureService } from './configuration/capture.service.js';
import { ConfigurationRepository } from './configuration/configuration.repository.js';
import { NextRevisionService } from './configuration/next-revision.service.js';
import { ReferenceResolutionService } from './configuration/reference-resolution.service.js';
import { SaveAdmissionService } from './configuration/save-admission.service.js';
import { SaveConfigurationService } from './configuration/save-configuration.service.js';
import { ChoiceResolutionService } from './creating-a-story/choice-resolution.service.js';
import { CreateStoryService } from './creating-a-story/create-story.service.js';
import { CreationReplayService } from './creating-a-story/creation-replay.service.js';
import { StoryCreationService } from './creating-a-story/story-creation.service.js';
import { StoryWritingService } from './creating-a-story/story-writing.service.js';
import { StoryListRepository } from './listing-stories/story-list.repository.js';
import { StoryListService } from './listing-stories/story-list.service.js';
import { MemberRepository } from './members/member.repository.js';
import { MembershipService } from './members/membership.service.js';
import { ParticipantService } from './members/participant.service.js';
import { ReceiptRepository } from './receipts/receipt.repository.js';
import { StoryReadingService } from './story/story-reading.service.js';
import { StoryRepository } from './story/story.repository.js';

/** What runs in a transaction, or on a client, that the caller holds. */
export interface StoryTransactionServices {
  readonly creation: StoryCreationService;
  readonly creationReplays: CreationReplayService;
  readonly captures: ConfigurationCaptureService;
  readonly participants: ParticipantService;
  readonly stories: StoryReadingService;
  readonly listing: StoryListService;
}

export interface StoryServices extends StoryTransactionServices {
  readonly creator: CreateStoryService;
  readonly configurations: SaveConfigurationService;
  readonly members: MembershipService;
}

/** The parts both factories connect their services from. */
function createStoryParts() {
  const stories = new StoryRepository();
  const members = new MemberRepository();
  const receipts = new ReceiptRepository();
  const configurations = new ConfigurationRepository();
  const storyteller = createProfilePinServices();
  const collections = createTransactionWriteServices();
  const references = new ReferenceResolutionService(collections.adoption);
  const creationReplays = new CreationReplayService(receipts, stories, members);
  const choices = new ChoiceResolutionService(
    storyteller.defaultProfile,
    storyteller.selection,
    references,
  );
  const services: StoryTransactionServices = {
    creation: new StoryCreationService(
      creationReplays,
      collections.managed,
      new StoryWritingService(stories, members, choices, configurations),
      receipts,
    ),
    creationReplays,
    captures: new ConfigurationCaptureService(
      stories,
      configurations,
      storyteller.capturedRevisions,
    ),
    participants: new ParticipantService(members),
    stories: new StoryReadingService(stories),
    listing: new StoryListService(new StoryListRepository()),
  };
  return {
    services,
    stories,
    members,
    receipts,
    configurations,
    storyteller,
    references,
  };
}

/** Creates the services a consumer composes into its own transactions, once per process. */
export function createStoryTransactionServices(): StoryTransactionServices {
  return createStoryParts().services;
}

/** Creates every Stories service over one database, once per process. */
export function createStoryServices(db: Db): StoryServices {
  const {
    services,
    stories,
    members,
    receipts,
    configurations,
    storyteller,
    references,
  } = createStoryParts();
  return {
    ...services,
    creator: new CreateStoryService(db, services.creation),
    configurations: new SaveConfigurationService(
      db,
      new SaveAdmissionService(stories, members, receipts),
      new NextRevisionService(
        configurations,
        storyteller.selection,
        references,
        stories,
      ),
      receipts,
    ),
    members: new MembershipService(db, stories, members),
  };
}
