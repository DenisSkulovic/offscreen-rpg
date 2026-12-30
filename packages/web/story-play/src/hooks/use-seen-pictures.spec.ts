import type { Passage } from '@offscreen/story-play/schemas';
import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { passage } from '../../test/fixtures/story';
import { useSeenPictures } from './use-seen-pictures';

const picture = (number: number, place?: number) =>
  ({ number, place, shape: 'square', state: 'offered' }) as const;

it('SPW-117 SPW-129 keeps the order of the text, and one that is gone while its passage stands', () => {
  const first: Passage = {
    ...passage(1, 'x'),
    pictures: [picture(2, 0), picture(1)],
  };
  const { result, rerender } = renderHook(useSeenPictures, {
    initialProps: first,
  });
  rerender({ ...first, pictures: [picture(1)] });
  expect(
    result.current.map((seen) => [seen.picture.number, seen.isGone]),
  ).toEqual([
    [2, true],
    [1, false],
  ]);
  rerender(passage(2, 'y'));
  expect(result.current).toEqual([]);
});
