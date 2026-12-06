import type { Meta, StoryObj } from '@storybook/react-vite';
import { Spinner } from '@offscreen/design-system';

const meta = {
  title: 'Feedback/Spinner',
  component: Spinner,
} satisfies Meta<typeof Spinner>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => <Spinner />,
};

export const Large: Story = {
  render: () => <Spinner className="size-8" />,
};
