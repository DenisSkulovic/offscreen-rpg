import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Button } from './button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from './sheet';

describe('Sheet trigger and close', () => {
  it('DS-20 opens a sheet from its trigger and closes it with the named close control', async () => {
    render(
      <Sheet>
        <SheetTrigger render={<Button variant="outline" />}>
          Open panel
        </SheetTrigger>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Route chart</SheetTitle>
            <SheetDescription>Ferry stops marked.</SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Open panel' }));
    expect(screen.getByRole('heading', { name: 'Route chart' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(
      screen.queryByRole('heading', { name: 'Route chart' }),
    ).not.toBeInTheDocument();
  });
});
