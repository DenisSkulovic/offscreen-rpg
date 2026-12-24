import { composeStories } from '@storybook/react-vite';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import * as alertDialogStories from '../../stories/alert-dialog.stories';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './alert-dialog';

describe('Alert dialog cancel', () => {
  it('DS-32 does not run the command when cancel is chosen', async () => {
    const onConfirm = vi.fn();
    render(
      <AlertDialog defaultOpen>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard draft</AlertDialogTitle>
            <AlertDialogDescription>
              Unsaved journal text will be removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={onConfirm}>
              Discard draft
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('Alert dialog action className', () => {
  it('DS-32 DS-34 leaves closing to the caller and applies a state className', async () => {
    const onConfirm = vi.fn();
    render(
      <AlertDialog defaultOpen>
        <AlertDialogContent>
          <AlertDialogTitle>Publish</AlertDialogTitle>
          <AlertDialogDescription>Publish the draft.</AlertDialogDescription>
          <AlertDialogAction
            className={(state) => (state.disabled ? 'is-off' : 'is-on')}
            onClick={onConfirm}
          >
            Confirm
          </AlertDialogAction>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const action = screen.getByRole('button', { name: 'Confirm' });
    expect(action).toHaveClass('is-on');
    await userEvent.click(action);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });
});

const AlertDialogs = composeStories(alertDialogStories);

describe('Alert dialog stories', () => {
  it('DS-32 discards only on the explicit confirm', async () => {
    const user = userEvent.setup();
    render(<AlertDialogs.DiscardDraft />);
    const count = screen.getByTestId('discard-count');
    const trigger = screen.getByRole('button', { name: 'Discard draft' });

    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(count).toHaveTextContent('Discarded 0');

    await user.click(trigger);
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Discard draft',
      }),
    );
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(count).toHaveTextContent('Discarded 1');
  });
});
