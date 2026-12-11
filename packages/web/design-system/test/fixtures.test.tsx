import { composeStories } from '@storybook/react-vite';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import * as alertDialogStories from '../stories/alert-dialog.stories';
import * as comboboxStories from '../stories/combobox.stories';
import * as dropdownStories from '../stories/dropdown-menu.stories';
import * as fieldStories from '../stories/field.stories';
import * as selectStories from '../stories/select.stories';
import { ExpressionIsolationFixture } from '../stories/fixtures/expression-isolation';
import { NeutralComposition } from '../stories/fixtures/neutral-composition';

// happy-dom has no Web Animations API; Base UI ScrollArea calls it on a timer.
beforeAll(() => {
  if (!('getAnimations' in Element.prototype)) {
    Object.assign(Element.prototype, { getAnimations: () => [] });
  }
});

describe('Story composition contracts', () => {
  const AlertDialogs = composeStories(alertDialogStories);
  const Comboboxes = composeStories(comboboxStories);
  const Dropdowns = composeStories(dropdownStories);
  const Fields = composeStories(fieldStories);
  const Selects = composeStories(selectStories);

  it('DS-20 opens the dropdown with its label naming the group', async () => {
    const user = userEvent.setup();
    render(<Dropdowns.Actions />);
    await user.click(screen.getByRole('button', { name: 'Travel ledger' }));
    expect(
      await screen.findByRole('group', { name: 'Route tools' }),
    ).toBeInTheDocument();
  });

  it('DS-32 discards only on the explicit confirm', async () => {
    const user = userEvent.setup();
    render(<AlertDialogs.DiscardDraft />);
    const count = screen.getByTestId('discard-count');
    const trigger = screen.getByRole('button', { name: 'Discard draft' });

    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(count).toHaveTextContent('Discarded 0');

    await user.click(trigger);
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Discard draft',
      }),
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(count).toHaveTextContent('Discarded 1');
  });

  it('DS-33 links field help and error text through aria-describedby', () => {
    render(
      <>
        <Fields.Default />
        <Fields.WithError />
      </>,
    );
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(
      'We never share your email.',
    );
    const code = screen.getByLabelText('Code');
    expect(code).toHaveAccessibleDescription('Enter a valid code.');
    expect(code).toHaveAttribute('aria-invalid', 'true');
  });

  it('DS-31 shows the select label while keeping the value as the ID', async () => {
    const user = userEvent.setup();
    render(<Selects.Default />);
    const trigger = screen.getByRole('combobox', { name: 'Option' });
    expect(trigger).toHaveTextContent('Option one');
    expect(screen.getByTestId('select-selected-id')).toHaveTextContent('one');
    await user.click(trigger);
    await user.click(await screen.findByRole('option', { name: 'Option two' }));
    expect(trigger).toHaveTextContent('Option two');
    expect(screen.getByTestId('select-selected-id')).toHaveTextContent('two');
  });

  it('DS-31 shows the combobox label while the value stays the ID, then clears', async () => {
    const user = userEvent.setup();
    render(<Comboboxes.Default />);
    const input = screen.getByRole('combobox', { name: 'Color' });
    await user.type(input, 'Blu');
    expect(screen.queryByRole('option', { name: 'Red' })).toBeNull();
    await user.click(await screen.findByRole('option', { name: 'Blue' }));
    expect(input).toHaveValue('Blue');
    const selected = screen.getByTestId('combobox-selected-id');
    expect(selected).toHaveTextContent('blue');
    await user.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(selected).toHaveTextContent('none');
    expect(input).toHaveValue('');
  });
});

describe('Shared fixture select identity', () => {
  it('DS-31 shows the neutral choice label and reports its ID', async () => {
    const user = userEvent.setup();
    render(<NeutralComposition />);
    const trigger = screen.getByRole('combobox', { name: 'Choice' });
    await user.click(trigger);
    await user.click(await screen.findByRole('option', { name: 'Choice 2' }));
    expect(trigger).toHaveTextContent('Choice 2');
    expect(screen.getByTestId('choice-status')).toHaveTextContent(
      'Selected choice-02',
    );
  });

  it('DS-31 DS-25 shows the expression choice label, keeps its ID and the disabled option', async () => {
    const user = userEvent.setup();
    render(<ExpressionIsolationFixture />);
    const trigger = screen.getByRole('combobox', { name: 'Choice' });
    await user.click(trigger);
    expect(
      await screen.findByRole('option', { name: 'Walk away' }),
    ).toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByRole('option', { name: 'Board the ferry' }));
    expect(trigger).toHaveTextContent('Board the ferry');
    expect(screen.getByTestId('selected-id')).toHaveTextContent('c-board');
  });
});
