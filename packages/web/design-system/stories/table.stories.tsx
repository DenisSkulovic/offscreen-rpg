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
  { item: 'Bonemeal', qty: 12, location: 'Balmora' },
  { item: 'Crab meat', qty: 8, location: 'Seyda Neen' },
  { item: 'Kvama eggs', qty: 24, location: 'Suran' },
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
