import type { Meta, StoryObj } from '@storybook/react-vite';
import { ActionButton } from '@offscreen/design-system';
import { expect } from 'storybook/test';

const meta = {
  title: 'Core/ActionButton',
  component: ActionButton,
  args: {
    status: 'idle',
    pendingLabel: 'Saving the story…',
    failure: 'The story could not be saved. Please try again.',
    children: 'Save the story',
  },
  render: (args) => (
    <div className="w-80">
      <ActionButton {...args} />
    </div>
  ),
} satisfies Meta<typeof ActionButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Pending: Story = {
  args: { status: 'pending' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Saving the story…',
    );
  },
};

export const Failed: Story = {
  args: { status: 'failed', variant: 'outline' },
};
