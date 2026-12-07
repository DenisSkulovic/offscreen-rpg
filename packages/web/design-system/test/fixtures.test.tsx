import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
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
