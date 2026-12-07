import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@offscreen/design-system';

const meta = {
  title: 'Core/Pagination',
  component: Pagination,
} satisfies Meta<typeof Pagination>;

export default meta;

type Story = StoryObj<typeof meta>;

export const LedgerPages: Story = {
  render: () => (
    <Pagination>
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious href="/ledger/1" />
        </PaginationItem>
        <PaginationItem>
          <PaginationLink href="/ledger/1">1</PaginationLink>
        </PaginationItem>
        <PaginationItem>
          <PaginationLink href="/ledger/2" isActive>
            2
          </PaginationLink>
        </PaginationItem>
        <PaginationItem>
          <PaginationLink href="/ledger/3">3</PaginationLink>
        </PaginationItem>
        <PaginationItem>
          <PaginationNext href="/ledger/3" />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  ),
};
