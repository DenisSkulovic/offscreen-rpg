import type { Meta, StoryObj } from '@storybook/react-vite';
import { Label, Switch } from '@offscreen/design-system';

const meta = {
  title: 'Forms/Switch',
  component: Switch,
} satisfies Meta<typeof Switch>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Switch id="switch-default" />
      <Label htmlFor="switch-default">Notifications</Label>
    </div>
  ),
};

export const Checked: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Switch id="switch-checked" defaultChecked />
      <Label htmlFor="switch-checked">Enabled</Label>
    </div>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Switch id="switch-disabled" disabled />
      <Label htmlFor="switch-disabled">Locked</Label>
    </div>
  ),
};

export const Invalid: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Switch id="switch-invalid" aria-invalid />
      <Label htmlFor="switch-invalid">Confirm</Label>
    </div>
  ),
};
