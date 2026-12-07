import type { Meta, StoryObj } from '@storybook/react-vite';
import { Textarea } from '@offscreen/design-system';

const meta = {
  title: 'Core/Textarea',
  component: Textarea,
} satisfies Meta<typeof Textarea>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    placeholder: 'Write a short note',
  },
};

export const Disabled: Story = {
  args: {
    placeholder: 'Disabled',
    disabled: true,
  },
};

export const Invalid: Story = {
  args: {
    placeholder: 'Invalid value',
    'aria-invalid': true,
  },
};
