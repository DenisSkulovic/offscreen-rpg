import type { Meta, StoryObj } from '@storybook/react-vite';
import { Field, FieldLabel, Switch } from '@offscreen/design-system';

const meta = {
  title: 'Forms/Switch',
  component: Switch,
} satisfies Meta<typeof Switch>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <Field orientation="horizontal">
      <Switch />
      <FieldLabel>Notifications</FieldLabel>
    </Field>
  ),
};

export const Checked: Story = {
  render: () => (
    <Field orientation="horizontal">
      <Switch defaultChecked />
      <FieldLabel>Enabled</FieldLabel>
    </Field>
  ),
};

export const Disabled: Story = {
  render: () => (
    <Field orientation="horizontal" disabled>
      <Switch />
      <FieldLabel>Locked</FieldLabel>
    </Field>
  ),
};

export const Invalid: Story = {
  render: () => (
    <Field orientation="horizontal" invalid>
      <Switch />
      <FieldLabel>Confirm</FieldLabel>
    </Field>
  ),
};
