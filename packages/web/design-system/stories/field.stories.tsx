import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
} from '@offscreen/design-system';

const meta = {
  title: 'Core/Field',
  component: Field,
} satisfies Meta<typeof Field>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <FieldGroup className="w-72">
      <Field>
        <FieldLabel htmlFor="field-email">Email</FieldLabel>
        <Input
          id="field-email"
          type="email"
          placeholder="you@example.com"
          aria-describedby="field-email-help"
        />
        <FieldDescription id="field-email-help">
          We never share your email.
        </FieldDescription>
      </Field>
    </FieldGroup>
  ),
};

export const Disabled: Story = {
  render: () => (
    <FieldGroup className="w-72">
      <Field data-disabled="true">
        <FieldLabel htmlFor="field-disabled">Username</FieldLabel>
        <Input id="field-disabled" disabled defaultValue="locked" />
      </Field>
    </FieldGroup>
  ),
};

export const WithError: Story = {
  render: () => (
    <FieldGroup className="w-72">
      <Field data-invalid="true">
        <FieldLabel htmlFor="field-error">Code</FieldLabel>
        <Input
          id="field-error"
          aria-invalid
          aria-describedby="field-error-message"
          defaultValue="bad"
        />
        <FieldError id="field-error-message">Enter a valid code.</FieldError>
      </Field>
    </FieldGroup>
  ),
};
