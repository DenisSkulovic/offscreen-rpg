import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLeaveWarning } from '@offscreen/design-system';
import { describe, expect, it } from 'vitest';
import {
  navigate,
  onLeaveQuestion,
  WithRouter,
} from '../../test/fixtures/router';
import { ControlShell } from './control-shell';

function ChangeInDoubt() {
  useLeaveWarning('Leave the change?');
  return null;
}

describe('ControlShell', () => {
  it('ADW-72 names Control and its environment and links home', () => {
    render(
      <ControlShell environment="dev">
        <p>content</p>
      </ControlShell>,
    );
    expect(
      screen.getByRole('link', { name: 'Offscreen Control' }),
    ).toHaveAttribute('href', '/control');
    expect(
      screen.getByText(/Local development only · dev/),
    ).toBeInTheDocument();
    expect(screen.getByText('content')).toBeInTheDocument();
  });

  it('ADW-23 the header asks before it leaves a change in doubt', async () => {
    const question = onLeaveQuestion(false);
    render(
      <ControlShell environment="dev">
        <ChangeInDoubt />
      </ControlShell>,
      { wrapper: WithRouter },
    );
    await userEvent
      .setup()
      .click(screen.getByRole('link', { name: 'Offscreen Control' }));
    expect(question).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });
});
