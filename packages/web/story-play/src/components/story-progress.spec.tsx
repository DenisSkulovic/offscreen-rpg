import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { commandState } from '../../test/fixtures/command';
import { StoryProgress } from './story-progress';

const unconfirmed = () =>
  screen.getByRole('region', { name: 'Unconfirmed request' });

describe('StoryProgress', () => {
  it.each([
    ['offline', /You are offline/],
    ['unavailable', /Live updates are unavailable/],
  ] as const)('SPW-22 SPW-65 says when %s', (connection, words) => {
    render(<StoryProgress command={commandState()} connection={connection} />);
    expect(screen.getByText(words)).toBeInTheDocument();
  });

  it('SPW-12 offers to check an unconfirmed request', async () => {
    const command = commandState({ status: 'unconfirmed' });
    render(<StoryProgress command={command} connection="live" />);
    await userEvent.click(
      within(unconfirmed()).getByRole('button', { name: 'Check status' }),
    );
    expect(command.checkStatus).toHaveBeenCalledOnce();
  });

  it('SPW-12 SPW-77 cannot be asked twice while checking, and keeps the focus', async () => {
    const command = commandState({ status: 'checking' });
    render(<StoryProgress command={command} connection="live" />);
    const check = screen.getByRole('button', { name: 'Check status' });
    await userEvent.click(check);
    expect(command.checkStatus).not.toHaveBeenCalled();
    expect(check).toBeEnabled();
  });

  it('SPW-6 SPW-12 a request being sent is not yet unconfirmed', () => {
    render(
      <StoryProgress
        command={commandState({ status: 'sending' })}
        connection="connecting"
      />,
    );
    expect(screen.getByText('Sending your request…')).toBeInTheDocument();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it.each([
    ['its refusal', { notice: 'allowanceUsedUp' }, /allowance cannot pay/],
    [
      'an unreadable record',
      { status: 'unreadable' },
      /cannot read its record/,
    ],
  ] as const)(
    'SPW-10 SPW-16 SPW-79 says %s as an alert, and nothing when nothing is wrong',
    (_name, state, words) => {
      const { rerender, container } = render(
        <StoryProgress command={commandState()} connection="live" />,
      );
      expect(container).toBeEmptyDOMElement();
      rerender(
        <StoryProgress command={commandState(state)} connection="live" />,
      );
      expect(screen.getByRole('alert')).toHaveTextContent(words);
    },
  );

  // Not built: the words of a refused choice are used for a retry too.
  it.fails('SPW-61 a refused retry asks to try again, not to choose', () => {
    render(
      <StoryProgress
        command={commandState({
          notice: 'maximumChanged',
          pressed: { kind: 'retry', attemptId: 'a', maximum: '1' },
        })}
        connection="live"
      />,
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent(/choose/i);
  });
});
