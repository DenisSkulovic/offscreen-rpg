import { composeStories } from '@storybook/react-vite';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import * as dropdownStories from '../../stories/dropdown-menu.stories';
import { DropdownMenu } from './dropdown-menu';

const Dropdowns = composeStories(dropdownStories);

describe('Dropdown menu stories', () => {
  it('DS-20 opens the dropdown with its label naming the group', async () => {
    expect(dropdownStories.default.component).toBe(DropdownMenu);
    const user = userEvent.setup();
    render(<Dropdowns.Actions />);
    await user.click(screen.getByRole('button', { name: 'Travel ledger' }));
    expect(
      await screen.findByRole('group', { name: 'Route tools' }),
    ).toBeInTheDocument();
  });
});
