import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StoryNav } from './story-nav';

describe('StoryNav', () => {
  it('SPW-4 holds the links between the pages of a story, apart from the passage', () => {
    render(
      <StoryNav>
        <a href="/x">Journal</a>
      </StoryNav>,
    );
    expect(
      within(screen.getByRole('navigation', { name: 'Story' })).getByRole(
        'link',
        { name: 'Journal' },
      ),
    ).toBeVisible();
  });
});
