import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@offscreen/design-system';

const meta = {
  title: 'Core/Dialog',
  component: Dialog,
} satisfies Meta<typeof Dialog>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        Open ledger
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Harbor office</DialogTitle>
          <DialogDescription>
            Confirm escort details for the courier bound for the island.
          </DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  ),
};
