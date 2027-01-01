import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { serveStory } from '../../test/fixtures/api';
import { renderWithQuery } from '../../test/fixtures/render';
import {
  OWNER,
  passage,
  problem,
  STORY,
  view,
} from '../../test/fixtures/story';
import { storyViewOptions } from '../queries';
import { PassageWays } from './passage-ways';

/** The story stands at this passage. */
const storyAt = (latest: number) => view(passage(latest, 'Now.'));
const wayOn = (name: string) => screen.queryByRole('link', { name });

const render = (number: number, client = scopedQueryClient()) =>
  renderWithQuery(
    <PassageWays storyId={STORY} ownerTag={OWNER} number={number} />,
    client,
  );

describe('the ways from a past passage', () => {
  it.each([
    { number: 1, previous: undefined, next: '/history/2' },
    { number: 2, previous: '/history/1', next: '' },
    { number: 3, previous: '/history/2', next: undefined },
  ])(
    'SPW-136 passage $number of 3 links to the passages before and after it',
    async ({ number, previous, next }) => {
      serveStory(() => storyAt(3));
      const { client } = render(number);
      await waitFor(() => {
        expect(client.isFetching()).toBe(0);
      });
      for (const [name, path] of [
        ['Previous passage', previous],
        ['Next passage', next],
      ] as const) {
        if (path === undefined) {
          expect(wayOn(name)).not.toBeInTheDocument();
        } else {
          expect(wayOn(name)).toHaveAttribute(
            'href',
            `/stories/${STORY}${path}`,
          );
        }
      }
    },
  );

  it('SPW-136 reads the story at a visit, so that a passage published since is not skipped', async () => {
    const client = scopedQueryClient();
    serveStory(() => storyAt(2));
    await client.query(storyViewOptions(OWNER, STORY));
    serveStory(() => storyAt(3));
    render(1, client);
    await waitFor(() => {
      expect(wayOn('Next passage')).toHaveAttribute(
        'href',
        `/stories/${STORY}/history/2`,
      );
    });
  });

  it('SPW-136 while the story cannot be read, leads back but not on', async () => {
    serveStory(() => problem(400, 'invalid_request'));
    const { client } = render(2);
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
    });
    expect(wayOn('Previous passage')).toBeInTheDocument();
    expect(wayOn('Next passage')).not.toBeInTheDocument();
  });
});
