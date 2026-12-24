import type { Meta, StoryObj } from '@storybook/react-vite';
import { NextPage } from '@offscreen/design-system';

const read = {
  hasNextPage: true,
  isFetchingNextPage: false,
  isFetchNextPageError: false,
  fetchNextPage: () => Promise.resolve({ hasNextPage: true }),
};

const meta = {
  title: 'Core/NextPage',
  component: NextPage,
  args: {
    read,
    label: 'More stories',
    failure: 'More stories could not be loaded.',
    listRef: { current: null },
  },
  render: (args) => (
    <div className="w-80">
      <NextPage {...args} />
    </div>
  ),
} satisfies Meta<typeof NextPage>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Reading: Story = {
  args: { read: { ...read, isFetchingNextPage: true } },
};

export const Failed: Story = {
  args: { read: { ...read, isFetchNextPageError: true } },
};
