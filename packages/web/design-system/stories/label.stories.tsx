import type { Meta, StoryObj } from '@storybook/react-vite';
import { Input, Label } from '@offscreen/design-system';

const meta = {
  title: 'Core/Label',
  component: Label,
} satisfies Meta<typeof Label>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <div className="grid w-64 gap-2">
      <Label htmlFor="label-default-input">Name</Label>
      <Input id="label-default-input" placeholder="Your name" />
    </div>
  ),
};

export const DisabledField: Story = {
  render: () => (
    <div className="grid w-64 gap-2" data-disabled="true">
      <Label htmlFor="label-disabled-input">Name</Label>
      <Input id="label-disabled-input" placeholder="Unavailable" disabled />
    </div>
  ),
};
