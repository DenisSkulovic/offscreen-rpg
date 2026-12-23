import type { Db } from '@offscreen/db';
import { CatalogueRepository } from './browsing-profiles/catalogue.repository.js';
import { DefaultProfileService } from './browsing-profiles/default-profile.service.js';
import { ProfileCatalogueService } from './browsing-profiles/profile-catalogue.service.js';
import { MembershipService } from './changing-a-profile/membership.service.js';
import { ProfileAvailabilityService } from './changing-a-profile/profile-availability.service.js';
import { ProfileMutationService } from './changing-a-profile/profile-mutation.service.js';
import { RevisionSavingService } from './changing-a-profile/revision-saving.service.js';
import { CreationReplayService } from './creating-a-profile/creation-replay.service.js';
import { ProfileCopyService } from './creating-a-profile/profile-copy.service.js';
import { ProfileCreationService } from './creating-a-profile/profile-creation.service.js';
import { RootWritingService } from './creating-a-profile/root-writing.service.js';
import { ContentCheckService } from './profiles/content-check.service.js';
import { ProfileTransactionService } from './profiles/profile-transaction.service.js';
import { ProfileRepository } from './profiles/profile.repository.js';
import { ReceiptRepository } from './profiles/receipt.repository.js';
import { RevisionRepository } from './profiles/revision.repository.js';
import { ProfileReadingService } from './reading-a-profile/profile-reading.service.js';
import { CapturedRevisionService } from './selecting-a-profile/captured-revision.service.js';
import { ProfileSelectionService } from './selecting-a-profile/profile-selection.service.js';

/** What a story needs of a profile, always on the caller's own transaction or client. */
export interface ProfilePinServices {
  readonly selection: ProfileSelectionService;
  readonly capturedRevisions: CapturedRevisionService;
  readonly defaultProfile: DefaultProfileService;
}

export interface StorytellerServices extends ProfilePinServices {
  readonly catalogue: ProfileCatalogueService;
  readonly reading: ProfileReadingService;
  readonly creation: ProfileCreationService;
  readonly copies: ProfileCopyService;
  readonly revisions: RevisionSavingService;
  readonly members: MembershipService;
  readonly availability: ProfileAvailabilityService;
}

export function createProfilePinServices(): ProfilePinServices {
  const revisions = new RevisionRepository();
  return {
    selection: new ProfileSelectionService(new ProfileRepository(), revisions),
    capturedRevisions: new CapturedRevisionService(revisions),
    defaultProfile: new DefaultProfileService(new CatalogueRepository()),
  };
}

/** Creates the profile services over one database, once per process. */
export function createStorytellerServices(db: Db): StorytellerServices {
  const profiles = new ProfileRepository();
  const revisions = new RevisionRepository();
  const receipts = new ReceiptRepository();
  const contents = new ContentCheckService(revisions);
  const transactions = new ProfileTransactionService(db);
  const mutations = new ProfileMutationService(
    transactions,
    profiles,
    receipts,
  );
  const creation = new ProfileCreationService(
    transactions,
    new CreationReplayService(receipts, profiles),
    new RootWritingService(profiles, revisions, contents),
    receipts,
  );
  return {
    ...createProfilePinServices(),
    catalogue: new ProfileCatalogueService(db, new CatalogueRepository()),
    reading: new ProfileReadingService(db, profiles, revisions),
    creation,
    copies: new ProfileCopyService(creation, profiles, revisions),
    revisions: new RevisionSavingService(mutations, revisions, contents),
    members: new MembershipService(mutations, profiles),
    availability: new ProfileAvailabilityService(
      mutations,
      profiles,
      revisions,
    ),
  };
}
