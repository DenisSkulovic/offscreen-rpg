import type { StorySummary } from '@offscreen/story-play/schemas';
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
    expect(
      screen
        .getByText('Tides: The setup is ready.')
        .closest('[aria-live="polite"]'),
    ).not.toBeNull();
  });

  it('STW-141 announces again a second story of the same title and state', () => {
    const tides = (first: StorySummary['state'], then: typeof first) => [
      story(1, 'Tides', first),
      story(2, 'Tides', then),
    ];
    const { rerender } = render(
      <StoryNews stories={tides('being_started', 'being_started')} />,
    );
    rerender(<StoryNews stories={tides('playable', 'being_started')} />);
    const words = 'Tides: Ready to play.';
    const said = screen.getByText(words);
    rerender(<StoryNews stories={tides('playable', 'playable')} />);
    // The same words are announced again only in a new node.
    expect(screen.getByText(words)).not.toBe(said);
  });
});
