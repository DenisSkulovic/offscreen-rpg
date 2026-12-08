import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Checkbox, Label } from '@offscreen/design-system';

const meta = {
  title: 'Forms/Checkbox',
  component: Checkbox,
} satisfies Meta<typeof Checkbox>;

export default meta;

type Story = StoryObj<typeof meta>;

function Row({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-2">{children}</div>;
}

export const Default: Story = {
  render: () => (
    <Row>
      <Checkbox id="checkbox-default" />
      <Label htmlFor="checkbox-default">Accept terms</Label>
    </Row>
  ),
};

export const Checked: Story = {
  render: () => (
    <Row>
      <Checkbox id="checkbox-checked" defaultChecked />
      <Label htmlFor="checkbox-checked">Subscribed</Label>
    </Row>
  ),
};

export const Disabled: Story = {
  render: () => (
    <Row>
      <Checkbox id="checkbox-disabled" disabled />
      <Label htmlFor="checkbox-disabled">Unavailable</Label>
    </Row>
  ),
};

export const Indeterminate: Story = {
  render: () => (
    <Row>
      <Checkbox id="checkbox-indeterminate" indeterminate />
      <Label htmlFor="checkbox-indeterminate">Partial selection</Label>
    </Row>
  ),
};

export const Invalid: Story = {
  render: () => (
    <Row>
      <Checkbox id="checkbox-invalid" aria-invalid />
      <Label htmlFor="checkbox-invalid">Required field</Label>
    </Row>
  ),
};
