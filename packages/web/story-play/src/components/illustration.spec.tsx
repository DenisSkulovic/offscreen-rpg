import type { Passage } from '@offscreen/story-play/schemas';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { held, servePost } from '../../test/fixtures/api';
import { renderWithQuery } from '../../test/fixtures/render';
import { accepted, OWNER, problem, STORY } from '../../test/fixtures/story';
import { Illustration } from './illustration';

const none = { state: 'none', maximum: '40000' } as const;

const show = (
  illustration: Passage['illustration'],
  { disabled = false } = {},
) =>
  renderWithQuery(
    <Illustration
      storyId={STORY}
      ownerTag={OWNER}
      passage={1}
      illustration={illustration}
      disabled={disabled}
    />,
  );

const control = () =>
  screen.getByRole('button', { name: 'Illustrate this passage' });
const ask = () => userEvent.click(control());

describe('Illustration', () => {
  it('SPW-45 shows nothing where the story has no illustrations', () => {
    expect(show(undefined).container).toBeEmptyDOMElement();
  });

  it('SPW-46 SPW-83 SPW-84 shows the stored image, described as that passage, at its size', () => {
    show({ state: 'shown', width: 1024, height: 768 });
    const image = screen.getByRole('img', {
      name: 'Illustration of passage 1',
    });
    expect(image).toHaveAttribute(
      'src',
      `/api/stories/${STORY}/passages/1/illustration?owner=${encodeURIComponent(OWNER)}`,
    );
    expect(image).toHaveAttribute('width', '1024');
    expect(image).toHaveAttribute('height', '768');
    expect(image).toHaveAttribute('loading', 'lazy');
  });

  it('SPW-45 hides an image that cannot be loaded, without a message', async () => {
    const { container } = show({ state: 'shown', width: 10, height: 10 });
    screen.getByRole('img').dispatchEvent(new Event('error'));
    await waitFor(() => {
      expect(container).toBeEmptyDOMElement();
    });
  });

  // Not built: the theme hides only what is marked, and the image is not.
  it.fails('SPW-76 the image goes when a person has turned art off', () => {
    show({ state: 'shown', width: 1024, height: 768 });
    expect(screen.getByRole('img').closest('[data-scenery]')).not.toBeNull();
  });

  it('SPW-47 shows a pending illustration with nothing to press', () => {
    show({ state: 'pending' });
    expect(screen.getByText('Illustration pending')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /llustrat/ }),
    ).not.toBeInTheDocument();
  });

  it('SPW-14 SPW-47 shows a failed illustration with a way to ask again and no amount', () => {
    show({ state: 'failed', maximum: '40000' });
    expect(screen.getByText('Illustration unavailable')).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Ask for the illustration again' }),
    ).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/\$/);
  });

  it('SPW-10 SPW-47 offers none while a paid control is blocked', () => {
    show(none, { disabled: true });
    expect(control()).toBeDisabled();
  });

  it('SPW-74 SPW-77 asks with the reported maximum, and is busy but keeps the focus meanwhile', async () => {
    const answer = held(accepted);
    const sent = servePost('passages/1/illustration', answer.respond);
    show(none);
    await ask();
    await ask();
    expect(control()).toHaveFocus();
    expect(control()).toHaveAttribute('aria-disabled', 'true');
    answer.release();
    await waitFor(() => {
      expect(control()).not.toHaveAttribute('aria-disabled', 'true');
    });
    expect(sent.map((call) => call.body)).toEqual([{ maximum: '40000' }]);
  });

  it('SPW-75 SPW-79 says a refusal as an alert, and may be asked again', async () => {
    servePost('passages/1/illustration', () => problem(503, 'writing_paused'));
    show(none);
    await ask();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Writing is paused for now. Nothing was started.',
    );
    expect(control()).not.toHaveAttribute('aria-disabled', 'true');
  });
});
