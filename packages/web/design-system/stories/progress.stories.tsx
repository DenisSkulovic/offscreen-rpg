import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from '@offscreen/design-system';

const meta = {
  title: 'Feedback/Progress',
  component: Progress,
} satisfies Meta<typeof Progress>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Determinate: Story = {
  args: { value: 45 },
  render: () => (
    <Progress value={45} className="w-full max-w-xs">
      <ProgressLabel>Upload</ProgressLabel>
      <ProgressValue />
    </Progress>
  ),
};

export const Indeterminate: Story = {
  args: { value: null },
  render: () => (
    <Progress value={null} className="w-full max-w-xs">
      <ProgressLabel>Loading</ProgressLabel>
    </Progress>
  ),
};
