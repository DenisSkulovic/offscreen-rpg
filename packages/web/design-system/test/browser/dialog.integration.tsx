import '../../.storybook/workshop.css';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  ReadFailure,
} from '../../src';

afterEach(async () => {
  cleanup();
  await page.viewport(1024, 768);
});

describe('DS-69 a dialog taller than the window', () => {
  it('DS-69 stays inside 320 by 256, is read to its end and is closed', async () => {
    await page.viewport(320, 256);
    render(
      <Dialog defaultOpen>
        <DialogContent>
          <DialogTitle>Ledger</DialogTitle>
          <DialogDescription>Every entry of the harbor.</DialogDescription>
          <div style={{ height: 600 }}>Rope</div>
          <DialogFooter>
            <Button>Accept</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Ledger' });
    await expect
      .poll(() => dialog.getBoundingClientRect().height)
      .toBeLessThanOrEqual(256);
    expect(dialog.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);

    // A click scrolls only what can scroll: a button outside the window stays out of reach.
    const accept = screen.getByRole('button', { name: 'Accept' });
    accept.scrollIntoView({ block: 'nearest' });
    expect(accept.getBoundingClientRect().bottom).toBeLessThanOrEqual(256);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await expect.poll(() => screen.queryByRole('dialog')).toBeNull();
  });
});

describe('DS-69 a dialog with a failed read in a scroller of its own', () => {
  it('DS-69 scrolls no further than its content', async () => {
    render(
      <Dialog defaultOpen>
        <DialogContent>
          <DialogTitle>Ledger</DialogTitle>
          <div style={{ height: 100, overflowY: 'auto' }}>
            <div style={{ height: 1500 }} />
            <ReadFailure title="Not read." onRetry={() => Promise.resolve()} />
          </div>
        </DialogContent>
      </Dialog>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Ledger' });
    expect(dialog.scrollHeight).toBe(dialog.clientHeight);
  });
});
