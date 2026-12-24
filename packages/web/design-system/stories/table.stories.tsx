import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@offscreen/design-system';

const meta = {
  title: 'Core/Table',
  component: Table,
} satisfies Meta<typeof Table>;

export default meta;

type Story = StoryObj<typeof meta>;

const supplies = [
  { item: 'Rope', qty: 12, location: 'Harbor' },
  { item: 'Lantern oil', qty: 8, location: 'Lighthouse' },
  { item: 'Sailcloth', qty: 24, location: 'Island' },
];

export const StaticLedger: Story = {
  render: () => (
    <Table>
      <TableCaption>Guild supply ledger (sample)</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Item</TableHead>
          <TableHead>Qty</TableHead>
          <TableHead>Location</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {supplies.map((row) => (
          <TableRow key={row.item}>
            <TableCell>{row.item}</TableCell>
            <TableCell>{row.qty}</TableCell>
            <TableCell>{row.location}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  ),
};

/** Wider than its place: a named region with a stop for Tab, which the arrow keys scroll. */
export const WiderThanItsPlace: Story = {
  // The browser measures the table once it is drawn.
  play: async ({ canvas }) => {
    await canvas.findByRole('region', { name: 'Guild supply ledger (sample)' });
  },
  render: () => (
    <div className="w-48">
      <Table>
        <TableCaption>Guild supply ledger (sample)</TableCaption>
        <TableBody>
          {supplies.map((row) => (
            <TableRow key={row.item}>
              <TableCell>{row.item}</TableCell>
              <TableCell>{row.qty}</TableCell>
              <TableCell>{row.location} warehouse, by the north pier</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  ),
};
