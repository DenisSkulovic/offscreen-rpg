import type { Meta, StoryObj } from '@storybook/react-vite';
import { ReadFailure } from '@offscreen/design-system';

const meta = {
  title: 'Feedback/ReadFailure',
  component: ReadFailure,
  args: {
    title: 'Your stories could not be loaded.',
    description: 'This may be temporary.',
    onRetry: () => Promise.resolve(),
    className: 'w-80',
  },
} satisfies Meta<typeof ReadFailure>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Retrying: Story = { args: { retrying: true } };

export const WithoutRetry: Story = {
  render: ({ title }) => <ReadFailure title={title} className="w-80" />,
};
