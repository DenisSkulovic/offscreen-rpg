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
  Element.prototype.getAnimations ??= () => [];
});

describe('Neutral composition fixture', () => {
  it('refuses an invalid submit with a linked error and zero count', async () => {
    const user = userEvent.setup();
    render(<NeutralComposition />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    const input = screen.getByLabelText('Name');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.getAttribute('aria-describedby')).toContain(
      'neutral-name-error',
    );
    expect(screen.getByTestId('submit-count')).toHaveTextContent('Submitted 0');
  });

  it('counts one valid submit, disables duplicates and keeps the count on reset', async () => {
    const user = userEvent.setup();
    render(<NeutralComposition />);
    await user.type(screen.getByLabelText('Name'), 'Ada');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByTestId('submit-count')).toHaveTextContent('Submitted 1');
    const submit = screen.getByRole('button', { name: /Submit/ });
    expect(submit).toBeDisabled();
    await user.click(submit);
    expect(screen.getByTestId('submit-count')).toHaveTextContent('Submitted 1');
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByTestId('submit-count')).toHaveTextContent('Submitted 1');
    expect(screen.getByRole('button', { name: 'Submit' })).toBeEnabled();
  });

  it('pages 1,000 logical rows 100 at a time with exact ranges', async () => {
    const user = userEvent.setup();
    render(<NeutralComposition />);
    await user.click(screen.getByRole('tab', { name: 'Data' }));
    const range = screen.getByTestId('row-range');
    expect(range).toHaveTextContent('Rows 1–100 of 1,000');
    expect(
      screen.getByRole('button', { name: 'Previous page' }),
    ).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(range).toHaveTextContent('Rows 101–200 of 1,000');
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(101);
    expect(table.querySelector('[data-row-id="row-101"]')).not.toBeNull();
    expect(table.querySelector('[data-row-id="row-1"]')).toBeNull();
  });

  it('renders 296 logical navigation entries initially', async () => {
    const user = userEvent.setup();
    render(<NeutralComposition />);
    await user.click(screen.getByRole('tab', { name: 'Navigation' }));
    const nav = screen.getByRole('navigation', { name: 'Document navigation' });
    expect(within(nav).getAllByRole('button')).toHaveLength(100);
    expect(within(nav).getAllByRole('link')).toHaveLength(196);
  });
});

describe('Expression isolation fixture', () => {
  const counter = (name: string) =>
    document.querySelector(`[data-counter="${name}"]`)!.textContent;

  it('keeps immutable fields and counters unchanged by appearance changes', async () => {
    const user = userEvent.setup();
    render(<ExpressionIsolationFixture />);
    const root = screen.getByTestId('expression-fixture');
    const before = {
      source: root.dataset.sourceId,
      choices: root.dataset.choiceIds,
      targets: root.dataset.targetIds,
      status: root.dataset.status,
    };
    for (const label of ['Cold', 'No art', 'Conflict', 'Warm']) {
      await user.click(screen.getByRole('radio', { name: label }));
    }
    expect(root.dataset.sourceId).toBe(before.source);
    expect(root.dataset.choiceIds).toBe('c-board,c-wait,c-leave');
    expect(root.dataset.targetIds).toBe(before.targets);
    expect(root.dataset.status).toBe(before.status);
    for (const name of [
      'commands',
      'mutations',
      'charges',
      'false-waits',
      'plot',
    ]) {
      expect(counter(name)).toBe('0');
    }
  });

  it('removes only the art for no-art and scopes conflict variables to the art', async () => {
    const user = userEvent.setup();
    render(<ExpressionIsolationFixture />);
    await user.click(screen.getByRole('radio', { name: 'Conflict' }));
    const art = screen.getByTestId('art');
    expect(art.style.getPropertyValue('--primary')).not.toBe('');
    expect(
      screen
        .getByTestId('expression-fixture')
        .style.getPropertyValue('--primary'),
    ).toBe('');
    await user.click(screen.getByRole('radio', { name: 'No art' }));
    expect(screen.queryByTestId('art')).toBeNull();
    expect(screen.getByText(/Lanterns sway/)).toBeTruthy();
  });

  it('increments only the command counter on the explicit synthetic command', async () => {
    const user = userEvent.setup();
    render(<ExpressionIsolationFixture />);
    await user.click(
      screen.getByRole('button', { name: 'Run synthetic command' }),
    );
    expect(counter('commands')).toBe('1');
    expect(counter('mutations')).toBe('0');
    expect(counter('charges')).toBe('0');
  });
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
