import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { commandState } from '../../test/fixtures/command';
import { uuid } from '../../test/fixtures/story';
import type { Command } from '../hooks/use-command';
import { CommandButton } from './command-button';

const body = {
  kind: 'setup',
  stepId: uuid(2),
  revision: 1,
  maximum: '7000',
} as const;
const areaRef = { current: null };

const show = (command: Command) =>
  render(
    <CommandButton command={command} body={body} areaRef={areaRef}>
      Write a new setup
    </CommandButton>,
  );
const button = () => screen.getByRole('button', { name: 'Write a new setup' });

describe('CommandButton', () => {
  it('SPW-95 sends its command at one press', async () => {
    const command = commandState();
    show(command);
    await userEvent.click(button());
    expect(command.send).toHaveBeenCalledExactlyOnceWith(body);
  });

  it('SPW-6 SPW-77 busy with its own command it keeps the focus', () => {
    show(commandState({ status: 'sending', pressed: body }));
    expect(button()).toBeEnabled();
    expect(button()).toHaveAttribute('aria-disabled', 'true');
  });

  it('SPW-95 cannot be pressed while another command is unresolved', () => {
    show(commandState({ status: 'unconfirmed' }));
    expect(button()).toBeDisabled();
  });
});
