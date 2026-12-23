import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { StoryPlay } from '@offscreen/story-play';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { uuidParam, VALIDATE } from '../../http/validation.pipe.js';
import { type AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerQueryTagGuard } from '../auth/owner-tag.guard.js';
import { served } from './refusal.mapper.js';
import { numberParam } from './story-play.schema.js';
import { STORY_PLAY } from './story-play.providers.js';

/** An `<img>` sends no header, so this controller has no header guard: the owner tag is `?owner=`. */
@Controller('stories')
export class StoryIllustrationController {
  constructor(
    @Inject(STORY_PLAY) private readonly storyPlay: StoryPlay | undefined,
  ) {}

  /** The stored image of a shown illustration (SP-217); never cached, never sniffed (API-76). */
  @Get(':storyId/passages/:number/illustration')
  @UseGuards(OwnerQueryTagGuard)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async illustration(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('number', { schema: numberParam, pipes: [VALIDATE] }) number: number,
  ): Promise<StreamableFile> {
    if (this.storyPlay === undefined) {
      throw new RefusalError('unavailable');
    }
    const image = served(
      await this.storyPlay.illustrations.readImage(
        { userId: request.user.id },
        { storyId, passage: number },
      ),
    );
    return new StreamableFile(image.bytes, { type: image.contentType });
  }
}
