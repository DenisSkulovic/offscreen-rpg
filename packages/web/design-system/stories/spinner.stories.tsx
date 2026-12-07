import type { Meta, StoryObj } from '@storybook/react-vite';
import { Spinner } from '@offscreen/design-system';

const meta = {
  title: 'Feedback/Spinner',
  component: Spinner,
} satisfies Meta<typeof Spinner>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Decorative: Story = {
  render: () => (
    <span className="inline-flex items-center gap-2 text-sm">
      <Spinner />
      Saving
    </span>
  ),
};

export const Named: Story = {
  render: () => <Spinner aria-label="Loading ledger" />,
};

export const Large: Story = {
  render: () => <Spinner className="size-8" />,
};
