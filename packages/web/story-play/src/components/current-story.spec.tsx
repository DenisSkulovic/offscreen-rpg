import type { StoryView } from '@offscreen/story-play/schemas';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { commandState } from '../../test/fixtures/command';
import { isAfter } from '../../test/fixtures/page';
import { promptState } from '../../test/fixtures/prompt';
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
      reading={{ offered, reached: !offered, settled: offered, dismiss }}
      prompt={promptState()}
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

  it('SPW-54 whatever arrives stands below the passage and its options', () => {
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

  it('SPW-27 hands the focus of a withdrawn notice to the heading, without scrolling', () => {
    const headingRef = { current: null as HTMLHeadingElement | null };
    const story = (offered: boolean) => (
      <CurrentStory
        ownerTag={OWNER}
        view={view(first)}
        command={commandState()}
        headingRef={headingRef}
        connection="unavailable"
        reading={{
          offered,
          reached: !offered,
          settled: true,
          dismiss: vi.fn(),
        }}
        prompt={promptState()}
      />
    );
    const { rerender } = renderWithQuery(story(true));
    screen.getByRole('button', { name: 'Read new passage' }).focus();
    const heading = screen.getByRole('heading', { name: 'Passage 1' });
    const focus = vi.spyOn(heading, 'focus');
    rerender(story(false));
    expect(heading).toHaveFocus();
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });

  // Not built: Story Play reports no ending.
  it.todo('SPW-56 says that the story has ended and offers nothing to choose');
  it.todo('SPW-130 a passage without options does not end the story by itself');

  it('SPW-27 offers a newer passage and dismisses the offer when taken', async () => {
    const dismiss = show(view(first), { offered: true });
    await userEvent.click(
      screen.getByRole('button', { name: 'Read new passage' }),
    );
    expect(dismiss).toHaveBeenCalledOnce();
  });
});
