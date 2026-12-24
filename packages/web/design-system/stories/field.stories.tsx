import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Checkbox,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Textarea,
} from '@offscreen/design-system';

const meta = {
  title: 'Core/Field',
  component: Field,
} satisfies Meta<typeof Field>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <Field className="w-72">
      <FieldLabel>Email</FieldLabel>
      <Input type="email" placeholder="you@example.com" />
      <FieldDescription>We never share your email.</FieldDescription>
    </Field>
  ),
};

export const Disabled: Story = {
  render: () => (
    <Field className="w-72" disabled>
      <FieldLabel>Username</FieldLabel>
      <Input defaultValue="locked" />
    </Field>
  ),
};

export const WithError: Story = {
  render: () => (
    <Field className="w-72" invalid>
      <FieldLabel>Code</FieldLabel>
      <Input defaultValue="bad" />
      <FieldDescription>Printed on the card.</FieldDescription>
      <FieldError>Enter a valid code.</FieldError>
    </Field>
  ),
};

export const LongText: Story = {
  render: () => (
    <Field className="w-72">
      <FieldLabel>What is your story about?</FieldLabel>
      <Textarea defaultValue="A lighthouse that went dark." />
      <FieldDescription>28 / 4000</FieldDescription>
    </Field>
  ),
};

export const Horizontal: Story = {
  render: () => (
    <Field className="w-72" orientation="horizontal">
      <Checkbox />
      <FieldLabel>
        This is below what the limit already counts. Those amounts remain owed.
      </FieldLabel>
    </Field>
  ),
};
