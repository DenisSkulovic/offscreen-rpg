import type { Meta, StoryObj } from '@storybook/react-vite';
import { LocalTime } from '@offscreen/design-system';

const meta = {
  title: 'Core/LocalTime',
  component: LocalTime,
  args: { iso: '2026-02-01T12:30:00.000Z' },
} satisfies Meta<typeof LocalTime>;

export default meta;

type Story = StoryObj<typeof meta>;

export const DateAndTime: Story = {};

export const DateOnly: Story = { args: { format: 'date' } };
