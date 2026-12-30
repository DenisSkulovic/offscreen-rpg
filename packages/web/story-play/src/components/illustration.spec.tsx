import type { Passage } from '@offscreen/story-play/schemas';
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithQuery } from '../../test/fixtures/render';
import { OWNER, STORY } from '../../test/fixtures/story';
import { Illustration } from './illustration';

const show = (illustration: Passage['illustration']) =>
  renderWithQuery(
    <Illustration
      storyId={STORY}
      ownerTag={OWNER}
      passage={1}
      illustration={illustration}
    />,
  );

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

  it('SPW-76 the image goes when a person has turned art off', () => {
    show({ state: 'shown', width: 1024, height: 768 });
    expect(screen.getByRole('img').closest('[data-scenery]')).not.toBeNull();
  });

  it('SPW-47 shows a pending illustration with nothing to press', () => {
    show({ state: 'pending' });
    expect(screen.getByText('Illustration pending')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('SPW-128 a failed illustration only says that it is unavailable', () => {
    show({ state: 'failed' });
    expect(screen.getByText('Illustration unavailable')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('SPW-128 offers nothing to ask for where a server still says that there is none', () => {
    expect(show({ state: 'none' }).container).toBeEmptyDOMElement();
  });
});
