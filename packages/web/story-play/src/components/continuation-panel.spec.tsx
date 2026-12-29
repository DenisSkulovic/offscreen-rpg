import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { commandState } from '../../test/fixtures/command';
import { uuid } from '../../test/fixtures/story';
import { ContinuationPanel } from './continuation-panel';

const failed = {
  state: 'failed',
  reason: 'deadline',
  retry: { attemptId: uuid(8), maximum: '15000' },
} as const;

const areaRef = { current: null };
const panel = () => screen.getByRole('region', { name: 'The next passage' });

describe('ContinuationPanel', () => {
  it('SPW-25 shows the reported activity, with nothing to press', () => {
    render(
      <ContinuationPanel
        step={{ state: 'writing', activity: 'reading' }}
        command={commandState()}
        areaRef={areaRef}
      />,
    );
    expect(
      within(panel()).getByText('The Storyteller is reading.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('SPW-17 offers to try a failed step again, naming the attempt', async () => {
    const command = commandState();
    render(
      <ContinuationPanel step={failed} command={command} areaRef={areaRef} />,
    );
    expect(within(panel()).getByText(/ran out of time/)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Try this step again' }),
    );
    expect(command.send).toHaveBeenCalledExactlyOnceWith({
      kind: 'retry',
      attemptId: uuid(8),
      maximum: '15000',
    });
  });

  it('SPW-17 does not offer it while a command is out', () => {
    render(
      <ContinuationPanel
        step={failed}
        command={commandState({ status: 'unreadable' })}
        areaRef={areaRef}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Try this step again' }),
    ).toBeDisabled();
  });

  it('SPW-77 the retry that was pressed is busy and keeps the focus', () => {
    render(
      <ContinuationPanel
        step={failed}
        command={commandState({
          status: 'sending',
          pressed: { kind: 'retry', ...failed.retry },
        })}
        areaRef={areaRef}
      />,
    );
    const retry = screen.getByRole('button', { name: 'Try this step again' });
    expect(retry).toBeEnabled();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
  });

  it.todo('SPW-18 taking longer than expected is its own state');
});
