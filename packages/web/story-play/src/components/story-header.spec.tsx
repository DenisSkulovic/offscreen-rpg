import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithQuery } from '../../test/fixtures/render';
import { passage, STORY, view } from '../../test/fixtures/story';
import { StoryHeader } from './story-header';

describe('StoryHeader', () => {
  it('SPW-4 names the story and links to its journal', () => {
    renderWithQuery(
      <StoryHeader
        storyId={STORY}
        ownerTag="tag"
        view={view(passage(1, 'x'))}
      />,
    );
    expect(screen.getByRole('heading', { name: 'The Lagoon' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Journal' })).toHaveAttribute(
      'href',
      `/stories/${STORY}/history`,
    );
  });
});
