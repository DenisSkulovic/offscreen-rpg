import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StoryRefused } from './story-refused';

describe('StoryRefused', () => {
  it('SPW-24 says the story is not available and leads to the list', () => {
    render(<StoryRefused />);
    expect(
      screen.getByRole('heading', { name: 'This story is not available' }),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'My stories' })).toHaveAttribute(
      'href',
      '/stories',
    );
  });
});
