import type { Passage as PassageData } from '@offscreen/story-play/schemas';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { held, servePost } from '../../test/fixtures/api';
import { queryWrapper, renderWithQuery } from '../../test/fixtures/render';
import {
  accepted,
  OWNER,
  passage,
  problem,
  STORY,
  uuid,
} from '../../test/fixtures/story';
import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { Passage } from './passage';
// What draws them loads late; importing it here keeps the first load out of a case's wait.
import { PictureSlot } from './picture-slot';

type Picture = NonNullable<PassageData['pictures']>[number];

const GATE = {
  number: 1,
  place: 1,
  shape: 'portrait',
  title: 'The gate',
  description: 'A rusted gate in fog',
} as const;
const offered: Picture = { ...GATE, state: 'offered', canAsk: true };
const pending: Picture = { ...GATE, state: 'pending', askedMsAgo: 125_000 };
const shown: Picture = { ...GATE, state: 'shown' };
const failed: Picture = {
  ...GATE,
  state: 'failed',
  canAsk: true,
  attempt: uuid(7),
};

const withPictures = (...pictures: Picture[]): PassageData => ({
  ...passage(1, 'One.\n\nTwo.'),
  pictures,
});

const element = (data: PassageData, disabled = false) => (
  <Passage
    passage={data}
    asking={{ storyId: STORY, ownerTag: OWNER, disabled }}
  />
);
function show(...pictures: Picture[]) {
  const client = scopedQueryClient();
  const view = render(element(withPictures(...pictures)), {
    wrapper: queryWrapper(client),
  });
  return {
    ...view,
    client,
    now: (...next: Picture[]) => {
      view.rerender(element(withPictures(...next)));
    },
  };
}

const line = () => screen.findByRole('button', { name: /^The gate/ });
const press = async () => userEvent.click(await line());
const frame = () => screen.getByRole('group', { name: 'The gate' });
const noFrame = () =>
  expect(screen.queryByRole('group')).not.toBeInTheDocument();
const route = 'passages/1/illustrations/1';

describe('the pictures of a passage', () => {
  it('SPW-117 one line with the title stands at its place, in the order given', async () => {
    const { container } = show(offered, {
      number: 2,
      shape: 'square',
      title: 'The sea',
      state: 'offered',
      canAsk: true,
    });
    await line();
    await screen.findByRole('button', { name: 'The sea' });
    expect(container.querySelector('article')?.textContent).toMatch(
      /One\..*The gate.*Two\..*The sea/,
    );
    noFrame();
  });

  it('SPW-117 whoever may not play, or cannot ask, sees no line', async () => {
    renderWithQuery(
      element(
        withPictures(
          { ...GATE, state: 'offered' },
          {
            ...shown,
            number: 2,
            title: 'Loaded',
          },
        ),
      ),
    );
    await screen.findByRole('group', { name: 'Loaded' });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('SPW-117 a place without a picture to ask for stays empty', () => {
    const { container } = renderWithQuery(
      <PictureSlot
        storyId={STORY}
        ownerTag={OWNER}
        passage={1}
        disabled={false}
        picture={{ ...GATE, state: 'offered' }}
        isGone={false}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('SPW-118 pressing the line asks for that picture alone and opens its frame, which takes the focus', async () => {
    const answer = held(accepted);
    const sent = servePost(route, answer.respond);
    show(offered);
    await press();
    expect(frame().contains(document.activeElement)).toBe(true);
    expect(frame()).toHaveAttribute('data-shape', 'portrait');
    answer.release();
    await waitFor(() => {
      expect(sent.map((call) => call.body)).toEqual([{ lastAttempt: null }]);
    });
  });

  // The widths are laid out only by a browser: apps/web/e2e/stories/pictures.spec.ts.
  it('SPW-126 a line is reached and pressed by keyboard, and the focus stays in its frame', async () => {
    const sent = servePost(route, accepted);
    show(offered);
    const control = await line();
    await userEvent.tab();
    expect(control).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(frame().contains(document.activeElement)).toBe(true);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
  });

  it('SPW-119 SPW-120 a pending picture has its frame from the start, with how long ago it was asked for', async () => {
    const view = show(pending);
    await waitFor(() => {
      expect(frame()).toHaveTextContent('Being drawn');
    });
    expect(frame()).toHaveTextContent('Asked for 2 minutes ago');
    expect(frame()).not.toHaveTextContent('%');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    view.now(shown);
    expect(screen.getByRole('img')).toBeInTheDocument();
    expect(frame()).toHaveAttribute('data-shape', 'portrait');
  });

  it('SPW-121 a picture asked for elsewhere changes only the words of its line, and a press orders nothing', async () => {
    const sent = servePost(route, accepted);
    const view = show(offered);
    await line();
    view.now(pending);
    expect(await line()).toHaveAccessibleName('The gate being drawn');
    view.now(shown);
    expect(await line()).toHaveAccessibleName('The gate ready');
    noFrame();
    view.now(failed);
    expect(await line()).toHaveAccessibleName('The gate failed');
    await press();
    expect(frame()).toHaveTextContent('This picture could not be drawn.');
    expect(sent).toEqual([]);
  });

  it('SPW-122 a failed picture is asked for again by naming the attempt that was seen', async () => {
    const sent = servePost(route, accepted);
    show(failed);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Ask again' }),
    );
    await waitFor(() => {
      expect(sent.map((call) => call.body)).toEqual([{ lastAttempt: uuid(7) }]);
    });
  });

  it('SPW-122 has no control to ask again where the story does not say so', async () => {
    show({ ...GATE, state: 'failed' });
    await waitFor(() => {
      expect(frame()).toHaveTextContent('This picture could not be drawn.');
    });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('SPW-123 a refusal is told in the frame, which stays, and nothing is sent by itself', async () => {
    const sent = servePost(route, () => problem(409, 'out_of_date'));
    show(offered);
    await press();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The story moved on, so nothing was started.',
    );
    expect(frame()).toContainElement(
      screen.getByRole('button', { name: 'Ask again' }),
    );
    expect(sent).toHaveLength(1);
  });

  it('SPW-75 an unknown outcome is no longer told once a read shows the picture being drawn, also after it fails', async () => {
    const answer = held(() => problem(500, 'internal'));
    servePost(route, answer.respond);
    const view = show(offered);
    await press();
    view.now({ ...pending, attempt: uuid(7) });
    answer.release();
    await waitFor(() => {
      expect(view.client.isMutating()).toBe(0);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.now(failed);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Ask again' }),
    ).toBeInTheDocument();
  });

  it('SPW-10 nothing can be asked for while a paid control is blocked', async () => {
    renderWithQuery(
      element(withPictures(offered, { ...failed, number: 2 }), true),
    );
    expect(await line()).toBeDisabled();
    expect(
      await screen.findByRole('button', { name: 'Ask again' }),
    ).toBeDisabled();
  });

  it('SPW-129 an open frame stays when the story no longer gives its picture', async () => {
    const view = show(pending);
    await screen.findByRole('group', { name: 'The gate' });
    view.now();
    expect(frame()).toHaveTextContent('This picture is unavailable.');
  });

  it('SPW-124 an image that cannot be loaded is loaded again, without an order', async () => {
    const sent = servePost(route, accepted);
    show(shown);
    (await screen.findByRole('img')).dispatchEvent(new Event('error'));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Load it again' }),
    );
    expect(screen.getByRole('img')).toBeInTheDocument();
    expect(frame().contains(document.activeElement)).toBe(true);
    expect(sent).toEqual([]);
  });

  it('SPW-125 SPW-83 SPW-84 the image is read from its offer, described as the Storyteller described it', async () => {
    const view = show(shown);
    expect(await screen.findByRole('img')).toHaveAccessibleName(
      'A rusted gate in fog',
    );
    expect(screen.getByRole('img')).toHaveAttribute(
      'src',
      `/api/stories/${STORY}/${route}?owner=${encodeURIComponent(OWNER)}`,
    );
    expect(screen.getByRole('img')).toHaveAttribute('loading', 'lazy');
    expect(frame()).toHaveAttribute('data-shape', 'portrait');
    view.now({ ...shown, description: undefined });
    expect(screen.getByRole('img')).toHaveAccessibleName(
      'Illustration of passage 1',
    );
  });

  it('SPW-76 every line and frame is marked to go with art turned off', async () => {
    show(offered, { ...shown, number: 2, title: 'Loaded' });
    expect((await line()).closest('[data-scenery]')).not.toBeNull();
    expect(
      screen.getByRole('group', { name: 'Loaded' }).closest('[data-scenery]'),
    ).not.toBeNull();
  });
});
