import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from './dropdown-menu';

describe('Dropdown menu', () => {
  it('DS-20 opens the dropdown with its label naming the group', async () => {
    const user = userEvent.setup();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Travel ledger</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuGroup>
            <DropdownMenuLabel>Route tools</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem>Mark ferry stop</DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    await user.click(screen.getByRole('button', { name: 'Travel ledger' }));
    expect(
      await screen.findByRole('group', { name: 'Route tools' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('separator')).toBeInTheDocument();
  });
});

describe('Dropdown submenu className', () => {
  it('DS-34 applies a function className on the submenu content', async () => {
    render(
      <DropdownMenu defaultOpen>
        <DropdownMenuTrigger>Ledger</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuSub defaultOpen>
            <DropdownMenuSubTrigger>More</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className={() => 'sub-mark'}>
              <DropdownMenuItem>Stop</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const item = await screen.findByRole('menuitem', { name: 'Stop' });
    expect(item.closest('[role="menu"]')).toHaveClass('sub-mark', 'min-w-24');
  });
});
