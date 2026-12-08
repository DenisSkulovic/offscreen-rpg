import type { Meta, StoryObj } from '@storybook/react-vite';
import { Input } from '@offscreen/design-system';

const meta = {
  title: 'Core/Input',
  component: Input,
} satisfies Meta<typeof Input>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    placeholder: 'Enter text',
    type: 'text',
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
