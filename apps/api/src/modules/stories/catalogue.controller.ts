import { Controller, Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { StarterRelease } from '@offscreen/content-packages';
import type { Database } from '@offscreen/db';
import {
  catalogueProfilesSchema,
  catalogueTemplatesSchema,
  starterSetupSchema,
  startersSchema,
} from '@offscreen/story-play/schemas';
import type { StorytellerServices } from '@offscreen/storyteller';
import { z } from 'zod';
import { DATABASE } from '../../host/host.providers.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { VALIDATE } from '../../http/validation.pipe.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { RequireOwnerTag } from '../auth/owner-tag.guard.js';
import { ApiTags } from '@nestjs/swagger';
import { DescribeRoute } from '../../openapi/route-description.mapper.js';

export const STARTER_RELEASE = Symbol('STARTER_RELEASE');
export const STORYTELLER = Symbol('STORYTELLER');

/** Only the selectable catalogue is a player route. */
const profilesQuery = z.strictObject({
  selectable: z.literal('true'),
  cursor: z.string().min(1).max(512).optional(),
});

/** What the launch form offers. */
@ApiTags('Story catalogue')
@Controller()
@RequireOwnerTag()
export class CatalogueController {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(STARTER_RELEASE) private readonly release: StarterRelease | null,
    @Inject(STORYTELLER) private readonly storyteller: StorytellerServices,
  ) {}

  @Get('storyteller/profiles')
  @DescribeRoute({
    summary: 'Lists the storytellers a story can start with',
    answer: catalogueProfilesSchema,
    refuses: [],
  })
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
  @DescribeRoute({
    summary: 'Lists the starter prompts',
    answer: catalogueTemplatesSchema,
    refuses: [],
  })
  templates() {
    return catalogueTemplatesSchema.parse({
      items: this.starter()
        .listTemplates()
        .map(({ key, title, summary }) => ({
          key,
          // API-126: the page of the release before requires both.
          version: 1,
          digest: '',
          title,
          summary,
          text: this.starter().getTemplate(key)?.text,
        })),
    });
  }

  @Get('starters')
  @DescribeRoute({
    summary: 'Lists the starters a story can begin from',
    answer: startersSchema,
    refuses: [],
  })
  starters() {
    const release = this.starter();
    return startersSchema.parse({
      items: release.listTemplates().map(({ key, title, summary }) => {
        const found = release.getTemplate(key);
        return {
          key,
          title,
          summary,
          prompt: found?.text,
          ...(found?.storyteller !== undefined && {
            storyteller: found.storyteller,
          }),
          hasSetup: found?.setup !== undefined,
        };
      }),
    });
  }

  @Get('starters/:key')
  @DescribeRoute({
    summary: 'Reads the prepared setup of a starter',
    answer: starterSetupSchema,
    refuses: ['not_found'],
  })
  starterSetup(@Param('key') key: string) {
    const setup = this.starter().getTemplate(key)?.setup;
    if (setup === undefined) {
      throw new RefusalError('not_found');
    }
    return starterSetupSchema.parse({ key, ...setup });
  }

  private starter(): StarterRelease {
    if (!this.release) {
      throw new RefusalError('unavailable');
    }
    return this.release;
  }
}
