import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Req,
  StreamableFile,
} from '@nestjs/common';
import type { StoryPlay } from '@offscreen/story-play';
import { uuidParam, VALIDATE } from '../../http/validation.pipe.js';
import { type AuthenticatedRequest } from '../auth/auth.guard.js';
import { RequireOwnerQueryTag } from '../auth/owner-tag.guard.js';
import { requireStoryPlay, served } from './refusal.mapper.js';
import { numberParam } from './story-play.schema.js';
import { STORY_PLAY } from './story-play.providers.js';
import { ApiTags } from '@nestjs/swagger';
import { DescribeMedia } from '../../openapi/route-description.mapper.js';

/** An `<img>` sends no header, so this controller has no header guard: the owner tag is `?owner=`. */
@ApiTags('Stories')
@Controller('stories')
export class StoryIllustrationController {
  constructor(
    @Inject(STORY_PLAY) private readonly storyPlay: StoryPlay | undefined,
  ) {}

  /** The stored image of a shown illustration (SP-217, API-87); never cached, never sniffed (API-79). */
  @Get(':storyId/passages/:number/illustration')
  @RequireOwnerQueryTag()
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @DescribeMedia({
    summary: 'Reads the image of a passage',
    media: 'image/*',
    refuses: ['not_found'],
  })
  async illustration(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('number', { schema: numberParam, pipes: [VALIDATE] }) number: number,
  ): Promise<StreamableFile> {
    const { illustrations } = requireStoryPlay(this.storyPlay);
    const image = served(
      await illustrations.readImage(
        { userId: request.user.id },
        { storyId, passage: number },
      ),
    );
    return new StreamableFile(image.bytes, { type: image.contentType });
  }
}
