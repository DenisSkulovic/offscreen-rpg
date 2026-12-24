import type { Meta, StoryObj } from '@storybook/react-vite';
import { Loading, Skeleton } from '@offscreen/design-system';

const meta = {
  title: 'Feedback/Loading',
  component: Loading,
} satisfies Meta<typeof Loading>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    label: 'Loading your stories',
    className: 'w-64 space-y-2',
    children: (
      <>
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
      </>
    ),
  },
};
