import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { story } from '../../test/fixtures/api';
import { StoryNews } from './story-news';

describe('StoryNews', () => {
  it('STW-141 says nothing of the first read, nor of a story that is only new to the list', () => {
    const { container, rerender } = render(
      <StoryNews stories={[story(1, 'Tides')]} />,
    );
    rerender(
      <StoryNews stories={[story(1, 'Tides'), story(2, 'Bells', 'set_up')]} />,
    );
    expect(container.textContent).toBe('');
  });

  it('STW-141 announces politely the title and the new state of a story', () => {
    const { rerender } = render(
      <StoryNews stories={[story(1, 'Tides', 'being_set_up')]} />,
    );
    rerender(<StoryNews stories={[story(1, 'Tides', 'set_up')]} />);
    expect(screen.getByText('Tides: The setup is ready.')).toHaveAttribute(
      'aria-live',
      'polite',
    );
  });
});
