import { composeStories } from '@storybook/react-vite';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import { ExpressionIsolationFixture } from '../../stories/fixtures/expression-isolation';
import { NeutralComposition } from '../../stories/fixtures/neutral-composition';
import * as selectStories from '../../stories/select.stories';
import { focusOutline } from '../../test/fixtures/focus-outline';
import {
  Select,
  SelectContent,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectTrigger,
} from './select';

// happy-dom has no Web Animations API; Base UI ScrollArea calls it on a timer.
beforeAll(() => {
  if (!('getAnimations' in Element.prototype)) {
    Object.assign(Element.prototype, { getAnimations: () => [] });
  }
});

const Selects = composeStories(selectStories);

describe('Select stories', () => {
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
});

describe('Shared fixture select identity', () => {
  it('DS-31 shows the neutral choice label and reports its ID', async () => {
    const user = userEvent.setup({ delay: null });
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

describe('Standalone keyboard focus outline', () => {
  it('DS-22 keeps the focus outline under ordinary and state-callback className', () => {
    render(
      <>
        <Select>
          <SelectTrigger aria-label="Pick" className="string-mark" />
        </Select>
        <Select>
          <SelectTrigger
            aria-label="Pick stateful"
            className={() => 'callback-mark'}
          />
        </Select>
      </>,
    );
    const targets = [
      [screen.getByRole('combobox', { name: 'Pick' }), 'string-mark'],
      [
        screen.getByRole('combobox', { name: 'Pick stateful' }),
        'callback-mark',
      ],
    ] as const;
    for (const [target, mark] of targets) {
      expect(target).toHaveClass(mark, ...focusOutline);
      expect(target).not.toHaveClass('outline-none');
    }
  });
});

describe('Select scroll buttons', () => {
  it('DS-34 applies a function className on both scroll buttons', async () => {
    render(
      <Select defaultOpen>
        <SelectTrigger aria-label="Option">Option</SelectTrigger>
        <SelectContent>
          <SelectScrollUpButton keepMounted className={() => 'up-mark'} />
          <SelectScrollDownButton keepMounted className={() => 'down-mark'} />
        </SelectContent>
      </Select>,
    );
    await screen.findByRole('listbox');
    expect(document.querySelector('.up-mark')).toHaveAttribute(
      'data-slot',
      'select-scroll-up-button',
    );
    expect(document.querySelector('.down-mark')).toHaveAttribute(
      'data-slot',
      'select-scroll-down-button',
    );
  });
});
