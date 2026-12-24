import '../../.storybook/workshop.css';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { Table, TableBody, TableCaption, TableCell, TableRow } from '../../src';

afterEach(cleanup);

/** A table 600 px wide in a place of `width`, before a button. */
const Ledger = ({ width }: { width: number }) => (
  <>
    <div style={{ width }}>
      <Table>
        <TableCaption>Ledger</TableCaption>
        <TableBody>
          <TableRow>
            <TableCell style={{ minWidth: 600 }}>Rope</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
    <button type="button">After</button>
  </>
);
const region = () => screen.queryByRole('region', { name: 'Ledger' });

describe('DS-51 a table wider than its place', () => {
  it('DS-51 is a named region that Tab reaches and the arrow keys scroll', async () => {
    render(<Ledger width={300} />);
    const scroller = await screen.findByRole('region', { name: 'Ledger' });
    await userEvent.tab();
    expect(scroller).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    await expect.poll(() => scroller.scrollLeft).toBeGreaterThan(0);
  });

  it('DS-51 is neither a region nor a stop for Tab while it fits', async () => {
    const { rerender } = render(<Ledger width={300} />);
    await expect.poll(region).not.toBeNull();
    rerender(<Ledger width={800} />);
    await expect.poll(region).toBeNull();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus();
  });
});
