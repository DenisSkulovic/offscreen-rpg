import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { CommandRecord } from '../command-record';
import { commandState } from '../../test/fixtures/command';
import { STORY } from '../../test/fixtures/story';
import { StoryProgress } from './story-progress';

const record: CommandRecord = {
  storyId: STORY,
  command: { kind: 'retry', attemptId: 'a', maximum: '1' },
};
const unconfirmed = () =>
  screen.getByRole('region', { name: 'Unconfirmed request' });

describe('StoryProgress', () => {
  it.each([
    ['offline', /You are offline/],
    ['unavailable', /Live updates are unavailable/],
  ] as const)('SPW-22 SPW-26 says when %s', (connection, words) => {
    render(<StoryProgress command={commandState()} connection={connection} />);
    expect(screen.getByText(words)).toBeInTheDocument();
  });

  it('SPW-12 offers to check an unconfirmed request', async () => {
    const command = commandState({ record });
    render(<StoryProgress command={command} connection="live" />);
    await userEvent.click(
      within(unconfirmed()).getByRole('button', { name: 'Check status' }),
    );
    expect(command.checkStatus).toHaveBeenCalledOnce();
  });

  it('SPW-12 cannot be asked twice while checking', () => {
    render(
      <StoryProgress
        command={commandState({ record, checking: true })}
        connection="live"
      />,
    );
    expect(screen.getByRole('button', { name: 'Check status' })).toBeDisabled();
  });

  it('SPW-6 SPW-15 a request being sent is not yet unconfirmed', () => {
    render(
      <StoryProgress
        command={commandState({ record, sending: true })}
        connection="connecting"
      />,
    );
    expect(screen.getByText('Sending your request…')).toBeInTheDocument();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });
});
