import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Button } from './button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from './collapsible';

describe('Collapsible disclosure', () => {
  it('DS-20 discloses collapsible content and reflects aria-expanded', async () => {
    render(
      <Collapsible defaultOpen={false}>
        <CollapsibleTrigger render={<Button variant="outline" />}>
          Survey notes
        </CollapsibleTrigger>
        <CollapsibleContent>Hidden ledger lines</CollapsibleContent>
      </Collapsible>,
    );

    const trigger = screen.getByRole('button', { name: 'Survey notes' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Hidden ledger lines')).toBeVisible();
  });
});
