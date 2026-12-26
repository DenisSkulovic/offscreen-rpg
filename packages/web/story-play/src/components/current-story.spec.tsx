import type { StoryView } from '@offscreen/story-play/schemas';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { commandState } from '../../test/fixtures/command';
import { isAfter } from '../../test/fixtures/page';
import { renderWithQuery } from '../../test/fixtures/render';
import { OWNER, passage, STORY, view } from '../../test/fixtures/story';
import { CurrentStory } from './current-story';

const first = passage(1, 'The tide is out.');

function show(
  shown: StoryView,
  { command = commandState(), offered = false, dismiss = vi.fn() } = {},
) {
  renderWithQuery(
    <CurrentStory
      ownerTag={OWNER}
      view={shown}
      command={command}
      headingRef={{ current: null }}
      connection="unavailable"
      reading={{ offered, settled: offered, dismiss }}
    />,
  );
  return dismiss;
}

describe('CurrentStory', () => {
  it('SPW-4 leads to the journal of the story', () => {
    show(view(first));
    expect(screen.getByRole('link', { name: 'Journal' })).toHaveAttribute(
      'href',
      `/stories/${STORY}/history`,
    );
  });

  it('SPW-45 SPW-54 whatever arrives stands below the passage and its options', () => {
    show(
      view(
        { ...first, illustration: { state: 'pending' } },
        { continuation: { state: 'writing', activity: 'drafting' } },
      ),
      { command: commandState({ notice: 'stillUnknown' }), offered: true },
    );
    const options = screen.getByRole('list', { name: 'What you can do' });
    expect(isAfter(options, screen.getByText('The tide is out.'))).toBe(true);
    for (const arriving of [
      screen.getByText(/Live updates are unavailable/),
      screen.getByRole('alert'),
      screen.getByText('The Storyteller is drafting.'),
      screen.getByText('Illustration pending'),
      screen.getByRole('button', { name: 'Read new passage' }),
    ]) {
      expect(isAfter(arriving, options)).toBe(true);
    }
  });

  // Not built: Story Play reports none of what these show.
  it.todo('SPW-56 says that the story has ended and offers nothing to choose');
  it.todo('SPW-69 shows a recap to whoever returns, beside the options');
  it.todo('SPW-71 leads to the people, places and threads told of so far');
  it.todo('SPW-72 leads to the adjustments that the story allows');

  it('SPW-27 offers a newer passage and dismisses the offer when taken', async () => {
    const dismiss = show(view(first), { offered: true });
    await userEvent.click(
      screen.getByRole('button', { name: 'Read new passage' }),
    );
    expect(dismiss).toHaveBeenCalledOnce();
  });
});
