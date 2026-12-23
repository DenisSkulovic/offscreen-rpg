import { Controller, Get, Inject, Query, Req, UseGuards } from '@nestjs/common';
import type { StarterRelease } from '@offscreen/content-packages';
import type { Database } from '@offscreen/db';
import {
  catalogueProfilesSchema,
  catalogueTemplatesSchema,
} from '@offscreen/story-play/schemas';
import type { StorytellerServices } from '@offscreen/storyteller';
import { z } from 'zod';
import { DATABASE } from '../../host/host.providers.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { VALIDATE } from '../../http/validation.pipe.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';

export const STARTER_RELEASE = Symbol('STARTER_RELEASE');
export const STORYTELLER = Symbol('STORYTELLER');

/** Only the selectable catalogue is a player route. */
const profilesQuery = z.strictObject({
  selectable: z.literal('true'),
  cursor: z.string().min(1).max(512).optional(),
});

/** What the launch form offers. */
@Controller()
@UseGuards(OwnerTagGuard)
export class CatalogueController {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(STARTER_RELEASE) private readonly release: StarterRelease | null,
    @Inject(STORYTELLER) private readonly storyteller: StorytellerServices,
  ) {}

  @Get('storyteller/profiles')
  async profiles(
    @Req() request: AuthenticatedRequest,
    @Query({ schema: profilesQuery, pipes: [VALIDATE] })
    query: z.infer<typeof profilesQuery>,
  ) {
    const page = await this.storyteller.reading.listSelectable(
      this.database.db,
      request.user.id,
      query.cursor === undefined ? {} : { cursor: query.cursor },
    );
    if ('status' in page) {
      throw new RefusalError('invalid_request');
    }
    const found = await this.storyteller.pins.findDefault(this.database.db);
    return catalogueProfilesSchema.parse({
      default: found.status === 'available' ? found.pin : null,
      ...page,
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

  private starter(): StarterRelease {
    if (!this.release) {
      throw new RefusalError('unavailable');
    }
    return this.release;
  }
}
