import { Controller, Get, Inject, Query, Req, UseGuards } from '@nestjs/common';
import type { StarterRelease } from '@offscreen/content-packages';
import type { Database } from '@offscreen/db';
import {
  catalogueExperiencesSchema,
  catalogueProfilesSchema,
  catalogueTemplatesSchema,
  creativeOptionsSchema,
} from '@offscreen/story-play/schemas';
import {
  CREATIVE_SETTINGS_LIMITS,
  INVENTION_DOMAINS,
  INVENTION_LEVELS,
  INVENTION_PRESETS,
} from '@offscreen/stories/schemas';
import { defaultProfile, listSelectableProfiles } from '@offscreen/storyteller';
import { z } from 'zod';
import { DATABASE } from '../../database-token.js';
import { RefusalError } from '../../http/refusal-codes.js';
import { VALIDATE } from '../../http/validation.js';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';

export const STARTER_RELEASE = Symbol('STARTER_RELEASE');

/** Only the selectable catalogue is a player route. */
const profilesQuery = z.strictObject({
  selectable: z.literal('true'),
  cursor: z.string().min(1).max(512).optional(),
});

/** What the launch form offers. */
@Controller()
@UseGuards(AuthGuard, OwnerTagGuard)
export class CatalogueController {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(STARTER_RELEASE) private readonly release: StarterRelease | null,
  ) {}

  @Get('storyteller/profiles')
  async profiles(
    @Req() request: AuthenticatedRequest,
    @Query({ schema: profilesQuery, pipes: [VALIDATE] })
    query: z.infer<typeof profilesQuery>,
  ) {
    const page = await listSelectableProfiles(
      this.database.db,
      request.user.id,
      query.cursor === undefined ? {} : { cursor: query.cursor },
    );
    if ('status' in page) {
      throw new RefusalError('invalid_request');
    }
    const found = await defaultProfile(this.database.db);
    return catalogueProfilesSchema.parse({
      default: found.status === 'available' ? found.pin : null,
      ...page,
    });
  }

  @Get('creative-settings/options')
  options() {
    return creativeOptionsSchema.parse({
      presets: INVENTION_PRESETS,
      domains: INVENTION_DOMAINS,
      levels: INVENTION_LEVELS,
      limits: CREATIVE_SETTINGS_LIMITS,
    });
  }

  @Get('starter/templates')
  templates() {
    return catalogueTemplatesSchema.parse({
      items: this.starter()
        .listTemplates()
        .map(({ key, version, digest, title, summary }) => ({
          key,
          version,
          digest,
          title,
          summary,
          text: this.starter().getTemplate(key)?.text,
        })),
    });
  }

  @Get('starter/experiences')
  experiences() {
    return catalogueExperiencesSchema.parse({
      items: this.starter().listExperiences(),
    });
  }

  private starter(): StarterRelease {
    if (!this.release) {
      throw new RefusalError('unavailable');
    }
    return this.release;
  }
}
