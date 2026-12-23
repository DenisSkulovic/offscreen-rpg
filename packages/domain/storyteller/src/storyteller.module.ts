import type { Db } from '@offscreen/db';
import { BuiltinAvailabilityService } from './builtins/builtin-availability.service.js';
import { BuiltinReleaseRepository } from './builtins/builtin-release.repository.js';
import { BuiltinReleaseService } from './builtins/builtin-release.service.js';
import { PublishBuiltinService } from './builtins/publish-builtin.service.js';
import { ReleaseRecordingService } from './builtins/release-recording.service.js';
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
import { SkillBlobRepository } from './skills/skill-blob.repository.js';
import { SkillPreparationService } from './skills/skill-preparation.service.js';
import { SkillPublishingService } from './skills/skill-publishing.service.js';
import { SkillSourceService } from './skills/skill-source.service.js';
import { SkillVersionRepository } from './skills/skill-version.repository.js';

/** What a story needs of a profile, always on the caller's own transaction or client. */
export interface ProfilePinServices {
  readonly selection: ProfileSelectionService;
  readonly capturedRevisions: CapturedRevisionService;
  readonly defaultProfile: DefaultProfileService;
  readonly skillSources: SkillSourceService;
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
    skillSources: new SkillSourceService(
      new SkillVersionRepository(),
      new SkillBlobRepository(),
    ),
  };
}

export interface SkillPreparationServices {
  readonly skillPreparation: SkillPreparationService;
}

/** What preparing a skill from its files needs: no database. */
export function createSkillPreparationServices(): SkillPreparationServices {
  return { skillPreparation: new SkillPreparationService() };
}

/** What the operator of the built-ins and skills works with. */
export interface StorytellerPublishingServices {
  readonly publication: PublishBuiltinService;
  readonly builtinAvailability: BuiltinAvailabilityService;
  readonly builtinReleases: BuiltinReleaseService;
  readonly skillPublishing: SkillPublishingService;
}

export function createStorytellerPublishingServices(
  db: Db,
): StorytellerPublishingServices {
  const profiles = new ProfileRepository();
  const revisions = new RevisionRepository();
  const releases = new BuiltinReleaseRepository();
  const skillPublishing = new SkillPublishingService(
    db,
    new SkillPreparationService(),
    new SkillVersionRepository(),
    new SkillBlobRepository(),
  );
  return {
    publication: new PublishBuiltinService(
      db,
      skillPublishing,
      new ReleaseRecordingService(
        profiles,
        releases,
        revisions,
        new ContentCheckService(revisions),
      ),
    ),
    builtinAvailability: new BuiltinAvailabilityService(db, profiles),
    builtinReleases: new BuiltinReleaseService(db, releases),
    skillPublishing,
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
