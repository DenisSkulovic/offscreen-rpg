import { createMemoryCache } from '@offscreen/cache';
import { BuiltinPublishingService } from './builtins/builtin-publishing.service.js';
import { BuiltinReleaseRepository } from './builtins/builtin-release.repository.js';
import { ProfileChangeService } from './changing-a-profile/profile-change.service.js';
import { ProfileCreationService } from './creating-a-profile/profile-creation.service.js';
import { ProfileRepository } from './profiles/profile.repository.js';
import { ReceiptRepository } from './profiles/receipt.repository.js';
import { RevisionRepository } from './profiles/revision.repository.js';
import { CatalogueRepository } from './reading-a-profile/catalogue.repository.js';
import { ProfileReadingService } from './reading-a-profile/profile-reading.service.js';
import { ProfilePinService } from './selecting-a-profile/profile-pin.service.js';
import type { ProfileRevisionCapture } from './selecting-a-profile/profile-pin.service.js';
import { SkillPublishingService } from './skills/skill-publishing.service.js';
import { SkillRepository } from './skills/skill.repository.js';

/** The built-ins a process keeps in memory: about a hundred revisions of full size. */
const BUILTIN_CACHE = {
  name: 'storyteller.revision',
  maxBytes: 2 * 1024 * 1024,
  lifetimeMs: 60 * 60 * 1000,
};

export interface StorytellerServices {
  readonly reading: ProfileReadingService;
  readonly creation: ProfileCreationService;
  readonly changes: ProfileChangeService;
  /** What a story needs of a profile, always on the caller's own client. */
  readonly pins: ProfilePinService;
  /** The operator's publication of the built-ins. */
  readonly builtins: BuiltinPublishingService;
  readonly skills: SkillPublishingService;
}

/**
 * Creates the six services once per process; each operation takes its database. With
 * `cacheBuiltins`, the pins keep the built-in revisions they read in memory (STL-48).
 */
export function createStorytellerServices({
  cacheBuiltins = false,
}: { readonly cacheBuiltins?: boolean } = {}): StorytellerServices {
  const profiles = new ProfileRepository();
  const revisions = new RevisionRepository();
  const receipts = new ReceiptRepository();
  const catalogue = new CatalogueRepository();
  const skillRows = new SkillRepository();
  const skills = new SkillPublishingService(skillRows);
  return {
    reading: new ProfileReadingService(profiles, revisions, catalogue),
    creation: new ProfileCreationService(profiles, revisions, receipts),
    changes: new ProfileChangeService(profiles, revisions, receipts),
    pins: new ProfilePinService(
      profiles,
      revisions,
      catalogue,
      skillRows,
      cacheBuiltins
        ? createMemoryCache<ProfileRevisionCapture>(BUILTIN_CACHE)
        : undefined,
    ),
    builtins: new BuiltinPublishingService(
      skills,
      profiles,
      revisions,
      new BuiltinReleaseRepository(),
    ),
    skills,
  };
}
