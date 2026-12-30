import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { StoryPlay } from '@offscreen/story-play';
import type { Request, Response } from 'express';
import { uuidParam, VALIDATE } from '../../http/validation.pipe.js';
import { type AuthenticatedRequest } from '../auth/auth.guard.js';
import { RequireOwnerQueryTag } from '../auth/owner-tag.guard.js';
import { requireStoryPlay, served } from './refusal.mapper.js';
import {
  numberParam,
  pictureParams,
  type PictureParams,
} from './story-play.schema.js';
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

  /**
   * The stored image of a shown illustration (SP-217, API-79, API-87), never sniffed. The reader's
   * browser may keep it and asks before each use (API-111 to API-113); a refusal keeps `no-store`.
   */
  @Get(':storyId/passages/:number/illustration')
  @RequireOwnerQueryTag()
  @Header('X-Content-Type-Options', 'nosniff')
  @DescribeMedia({
    summary: 'Reads the image of a passage',
    details:
      'Answers 304 without a body when If-None-Match names the ETag of the image.',
    media: 'image/*',
    refuses: ['not_found'],
  })
  async illustration(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('number', { schema: numberParam, pipes: [VALIDATE] }) number: number,
  ): Promise<StreamableFile | undefined> {
    return await this.answer(request, response, {
      storyId,
      passage: number,
    });
  }

  /** API-120: the image of one of the pictures that a passage offers, answered in the same way. */
  @Get(':storyId/passages/:number/illustrations/:offer')
  @RequireOwnerQueryTag()
  @Header('X-Content-Type-Options', 'nosniff')
  @DescribeMedia({
    summary: 'Reads the image of an offered picture',
    details:
      'Answers 304 without a body when If-None-Match names the ETag of the image.',
    media: 'image/*',
    refuses: ['not_found'],
  })
  async picture(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
    @Param({ schema: pictureParams, pipes: [VALIDATE] })
    { storyId, number: passage, offer }: PictureParams,
  ): Promise<StreamableFile | undefined> {
    return await this.answer(request, response, { storyId, passage, offer });
  }

  /** The image at an address, or that the reader's copy is still the one (API-111 to API-113). */
  private async answer(
    request: AuthenticatedRequest,
    response: Response,
    at: {
      readonly storyId: string;
      readonly passage: number;
      readonly offer?: number;
    },
  ): Promise<StreamableFile | undefined> {
    const { illustrations } = requireStoryPlay(this.storyPlay);
    const image = served(
      await illustrations.readImage({ userId: request.user.id }, at, (digest) =>
        this.isHeld(request, response, digest),
      ),
    );
    response.setHeader('Cache-Control', 'private, no-cache');
    response.setHeader('ETag', `"${image.digest}"`);
    if ('unchanged' in image) {
      response.status(304);
      return undefined;
    }
    return new StreamableFile(image.bytes, { type: image.contentType });
  }

  /**
   * Whether `If-None-Match` names the digest, as Express compares it (`req.fresh`) with the
   * response's tag. The tag is taken off again: a read that fails after this must carry none.
   */
  private isHeld(
    request: Request,
    response: Response,
    digest: string,
  ): boolean {
    response.setHeader('ETag', `"${digest}"`);
    const held = request.fresh;
    response.removeHeader('ETag');
    return held;
  }
}
