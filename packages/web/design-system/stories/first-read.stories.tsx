import type { Meta, StoryObj } from '@storybook/react-vite';
import { FirstRead, Loading, Skeleton } from '@offscreen/design-system';

const meta = {
  title: 'Feedback/FirstRead',
  component: FirstRead,
  args: {
    failed: false,
    title: 'Your stories could not be loaded.',
    onRetry: () => Promise.resolve(),
    className: 'w-80',
    children: (
      <Loading label="Loading your stories" className="w-80">
        <Skeleton className="h-24" />
      </Loading>
    ),
  },
} satisfies Meta<typeof FirstRead>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Failed: Story = { args: { failed: true } };
