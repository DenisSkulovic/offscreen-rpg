import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { servePost } from '../test/fixtures/api';
import { OWNER, STORY } from '../test/fixtures/story';
import {
  illustrationImagePath,
  offerImagePath,
  postIllustration,
} from './illustration-requests';

describe('illustration requests', () => {
  it('SPW-83 reads the image with the owner tag in its address', () => {
    expect(illustrationImagePath('a b&c', 's/1', 2)).toBe(
      '/api/stories/s%2F1/passages/2/illustration?owner=a%20b%26c',
    );
  });

  it('SPW-74 asks for an illustration with no body, and accepts only a 202', async () => {
    let status = 202;
    const sent = servePost('passages/1/illustration', () =>
      HttpResponse.json({}, { status }),
    );
    const request = {
      ownerTag: OWNER,
      storyId: STORY,
      passage: 1,
    };
    await expect(postIllustration(request)).resolves.toEqual({});
    expect(sent.map((call) => call.body)).toEqual([null]);
    status = 200;
    await expect(postIllustration(request)).rejects.toMatchObject({ status });
  });

  it('SPW-83 SPW-122 names a picture that the passage offers by its number', async () => {
    const sent = servePost('passages/1/illustrations/3', () =>
      HttpResponse.json({}, { status: 202 }),
    );
    await postIllustration({
      ownerTag: OWNER,
      storyId: STORY,
      passage: 1,
      offer: { number: 3, lastAttempt: null },
    });
    expect(sent.map((call) => call.body)).toEqual([{ lastAttempt: null }]);
    expect(offerImagePath('a b', 's', 1, 3)).toBe(
      '/api/stories/s/passages/1/illustrations/3?owner=a%20b',
    );
  });
});
