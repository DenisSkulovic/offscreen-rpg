import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  harborPresentation,
  harborScope,
  resolveFixture,
} from '../presentation/fixtures';
import {
  PlayerStoryFrame,
  type PlayerStoryFrameProps,
} from './player-story-frame';
import { resolvePlayerPaint } from './player-paint';

const neutral = resolvePlayerPaint(null);
const harbor = resolvePlayerPaint(
  resolveFixture(harborPresentation, harborScope),
);

function props(
  overrides: Partial<PlayerStoryFrameProps> = {},
): PlayerStoryFrameProps {
  return {
    storyId: 'story-1',
    passageId: 'passage-1',
    paint: neutral,
    storyLabel: 'Greywake',
    passageTitle: 'Someone at the door',
    paragraphs: ['The landing is wet.'],
    intentions: [
      { id: 'ask', label: 'Ask who sent the visitor' },
      { id: 'withdraw', label: 'Withdraw to the shelter' },
    ],
    onIntentionSelect: () => undefined,
    renderJournal: (active) => (
      <p>{active ? 'Journal open' : 'Journal closed'}</p>
    ),
    ...overrides,
  };
}

function setHash(hash: string) {
  act(() => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('PlayerStoryFrame', () => {
  it('renders neutral Journal link and direct collection without query hooks', () => {
    render(<PlayerStoryFrame {...props()} />);
    expect(screen.getByRole('link', { name: 'My Stories' })).toHaveAttribute(
      'href',
      '/stories#my-stories',
    );
    expect(
      screen.getByRole('heading', { name: 'Someone at the door' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Journal closed')).not.toBeVisible();
  });

  it('keeps ids stable and hides inert actions in Journal mode', async () => {
    const onSelect = vi.fn();
    const { container } = render(
      <PlayerStoryFrame
        {...props({
          paint: harbor,
          interactionId: 'interaction-harbor',
          onIntentionSelect: onSelect,
        })}
      />,
    );
    const ids = [...container.querySelectorAll('[data-intention-id]')].map(
      (el) => el.getAttribute('data-intention-id'),
    );
    expect(ids).toEqual(['ask', 'withdraw']);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Withdraw/ }));
    expect(onSelect).toHaveBeenCalledWith('withdraw');
    setHash('#story-journal');
    expect(screen.queryByRole('button', { name: /Withdraw/ })).toBeNull();
    expect(screen.getByText('Journal open')).toBeVisible();
    expect(container.querySelector('#story-frame-now')).toHaveAttribute(
      'inert',
    );
    expect(container.querySelector('#story-frame-now')).toHaveAttribute(
      'hidden',
    );
  });

  it('shows no cue on first mount or same-passage refresh', () => {
    const { rerender } = render(<PlayerStoryFrame {...props()} />);
    expect(
      screen.queryByRole('button', { name: 'Read new passage' }),
    ).toBeNull();
    rerender(
      <PlayerStoryFrame
        {...props({ paragraphs: ['Refetched same passage.'] })}
      />,
    );
    expect(
      screen.queryByRole('button', { name: 'Read new passage' }),
    ).toBeNull();
  });

  it('cues a distinct passage, keeps it while Journal is active and focuses heading on explicit read', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<PlayerStoryFrame {...props()} />);
    setHash('#story-journal');
    rerender(
      <PlayerStoryFrame
        {...props({
          passageId: 'passage-2',
          passageTitle: 'Morning',
          paragraphs: ['New day.'],
        })}
      />,
    );
    const cue = screen.getByRole('button', { name: 'Read new passage' });
    expect(cue).toBeInTheDocument();
    setHash('#story-frame-now');
    expect(
      screen.getByRole('button', { name: 'Read new passage' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Morning' })).not.toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Read new passage' }));
    expect(screen.getByRole('heading', { name: 'Morning' })).toHaveFocus();
    expect(
      screen.queryByRole('button', { name: 'Read new passage' }),
    ).toBeNull();
  });

  it('focuses the heading on explicit switch but not on hash back/forward', async () => {
    const user = userEvent.setup();
    render(<PlayerStoryFrame {...props()} />);
    await user.click(screen.getByRole('link', { name: 'Journal' }));
    // jsdom does not complete fragment navigation for this anchor; apply it as the browser would.
    setHash('#story-journal');
    expect(
      await screen.findByRole('heading', { name: 'Journal' }),
    ).toHaveFocus();
    (document.activeElement as HTMLElement).blur();
    setHash('#story-frame-now');
    expect(
      screen.getByRole('heading', { name: 'Someone at the door' }),
    ).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it('falls back to the reader heading only when the focused choice is removed', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<PlayerStoryFrame {...props()} />);
    await user.click(screen.getByRole('button', { name: /Ask who/ }));
    rerender(
      <PlayerStoryFrame
        {...props({
          passageId: 'passage-2',
          passageTitle: 'Next',
          intentions: [{ id: 'other', label: 'Something else' }],
        })}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Next' })).toHaveFocus();
  });

  it('does not steal focus when the focused choice survives or focus moved', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<PlayerStoryFrame {...props()} />);
    await user.click(screen.getByRole('button', { name: /Ask who/ }));
    rerender(
      <PlayerStoryFrame
        {...props({ passageId: 'passage-2', passageTitle: 'Next' })}
      />,
    );
    expect(screen.getByRole('button', { name: /Ask who/ })).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'Next' })).not.toHaveFocus();
  });

  it('handles long, characterless content with preserved choice ids', () => {
    const long = 'Слово '.repeat(400);
    const { container } = render(
      <PlayerStoryFrame
        {...props({
          storyLabel: 'Невыговоримое-имя',
          passageTitle: null,
          paragraphs: [long],
          intentions: [{ id: 'opt-ß', label: '' }],
        })}
      />,
    );
    expect(
      container.querySelector('[data-intention-id="opt-ß"]'),
    ).not.toBeNull();
    expect(container.textContent).toContain('Слово');
  });
});
