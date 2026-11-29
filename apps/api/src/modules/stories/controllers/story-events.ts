import {
  Controller,
  Header,
  HttpException,
  Inject,
  Optional,
  Param,
  Req,
  ServiceUnavailableException,
  Sse,
  type MessageEvent,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Observable } from 'rxjs';
import { StoryError } from '@offscreen/story-engine/stories';
import { StoryPlayerIdentity } from '../story-player-identity.js';
import { IdentityService } from '../../auth/identity.js';
import { getWebV1Context } from '../../auth/web-v1-context.js';
import { webOwnerTagsEqual } from '../../auth/web-owner-tag.js';
import type { StorySeam } from '../game-authority-client.js';
import type { StoryUpdateHub } from '../story-update-hub.js';
import {
  mapStoryErrorToHttp,
  STORY_SEAM,
  STORY_UPDATE_HUB,
} from '../story-http-context.js';

@Controller('stories')
export class StoriesEventsController {
  constructor(
    @Inject(StoryPlayerIdentity)
    private readonly playerIdentity: StoryPlayerIdentity,
    @Optional()
    @Inject(STORY_UPDATE_HUB)
    private readonly updates: StoryUpdateHub | null,
    @Inject(STORY_SEAM)
    private readonly seam: StorySeam,
    @Optional()
    @Inject(IdentityService)
    private readonly identity?: IdentityService,
  ) {}

  /**
   * Authenticated committed-view invalidation hints (W16).
   * Never emits narrative; clients must GET the authorized snapshot.
   */
  @Sse(':id/updates')
  @Header('Cache-Control', 'no-store, no-transform')
  @Header('X-Accel-Buffering', 'no')
  async storyUpdates(
    @Req() request: Request,
    @Param('id') id: string,
  ): Promise<Observable<MessageEvent>> {
    if (!this.updates) {
      throw new ServiceUnavailableException('Story updates unavailable');
    }
    // Initial guard (admits and, for v1, writes the owner header) before the seam.
    const user = await this.playerIdentity.requireStoryPlayer(request.headers);
    // Captured before the response starts; periodic rechecks never write headers.
    const headers = request.headers;
    const v1 = getWebV1Context(headers);
    const expectedTag = v1?.admittedTag();
    try {
      await this.seam.read({ ownerId: user.id, storyId: id });
    } catch (error) {
      if (error instanceof StoryError) {
        throw mapStoryErrorToHttp(error);
      }
      throw new ServiceUnavailableException('Story unavailable');
    }
    try {
      return this.updates.subscribe({
        ownerId: user.id,
        storyId: id,
        stillAuthorized: async () => {
          try {
            if (v1) {
              if (!expectedTag || !this.identity || headers.authorization) {
                return false;
              }
              // Fresh actual native proof; compares tag and original owner.
              const proof = await this.identity.resolvePlayerProof(headers, true);
              if (
                proof.user.id !== user.id ||
                !webOwnerTagsEqual(expectedTag, proof.ownerTag)
              ) {
                return false;
              }
            } else {
              await this.playerIdentity.requireStoryPlayer(headers);
            }
            await this.seam.read({ ownerId: user.id, storyId: id });
            return true;
          } catch {
            return false;
          }
        },
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message === 'story_stream_limit' ||
          error.message === 'owner_stream_limit')
      ) {
        throw new HttpException({ code: 'rate_limited' }, 429);
      }
      throw new ServiceUnavailableException('Story updates unavailable');
    }
  }
}
