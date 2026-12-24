import type { Meta, StoryObj } from '@storybook/react-vite';
import { Checkbox, Field, FieldLabel } from '@offscreen/design-system';

const meta = {
  title: 'Forms/Checkbox',
  component: Checkbox,
} satisfies Meta<typeof Checkbox>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <Field orientation="horizontal">
      <Checkbox />
      <FieldLabel>Accept terms</FieldLabel>
    </Field>
  ),
};

export const Checked: Story = {
  render: () => (
    <Field orientation="horizontal">
      <Checkbox defaultChecked />
      <FieldLabel>Subscribed</FieldLabel>
    </Field>
  ),
};

export const Disabled: Story = {
  render: () => (
    <Field orientation="horizontal" disabled>
      <Checkbox />
      <FieldLabel>Unavailable</FieldLabel>
    </Field>
  ),
};

export const Indeterminate: Story = {
  render: () => (
    <Field orientation="horizontal">
      <Checkbox indeterminate />
      <FieldLabel>Partial selection</FieldLabel>
    </Field>
  ),
};

export const Invalid: Story = {
  render: () => (
    <Field orientation="horizontal" invalid>
      <Checkbox />
      <FieldLabel>Required field</FieldLabel>
    </Field>
  ),
};
