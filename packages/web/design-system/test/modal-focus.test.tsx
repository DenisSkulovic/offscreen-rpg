import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Button } from '../src/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '../src/components/dialog';

describe('modal focus', () => {
  it('DS-21 moves focus in on open, closes the topmost on Escape and returns focus', async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger render={<Button />}>Open outer</DialogTrigger>
        <DialogContent>
          <DialogTitle>Outer</DialogTitle>
          <DialogDescription>Outer dialog.</DialogDescription>
          <Dialog>
            <DialogTrigger render={<Button />}>Open inner</DialogTrigger>
            <DialogContent>
              <DialogTitle>Inner</DialogTitle>
              <DialogDescription>Inner dialog.</DialogDescription>
            </DialogContent>
          </Dialog>
        </DialogContent>
      </Dialog>,
    );
    const outerTrigger = screen.getByRole('button', { name: 'Open outer' });
    await user.click(outerTrigger);
    const outer = await screen.findByRole('dialog', { name: 'Outer' });
    expect(outer.contains(document.activeElement)).toBe(true);

    const innerTrigger = screen.getByRole('button', { name: 'Open inner' });
    await user.click(innerTrigger);
    const inner = await screen.findByRole('dialog', { name: 'Inner' });
    expect(inner.contains(document.activeElement)).toBe(true);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Inner' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Outer' })).toBeInTheDocument();
    expect(document.activeElement).toBe(innerTrigger);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Outer' })).toBeNull();
    expect(document.activeElement).toBe(outerTrigger);
  });
});
