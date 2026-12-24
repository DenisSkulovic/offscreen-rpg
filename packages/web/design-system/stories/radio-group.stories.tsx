import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Field,
  FieldError,
  FieldItem,
  FieldLabel,
  FieldTitle,
  RadioGroup,
  RadioGroupItem,
} from '@offscreen/design-system';

const meta = {
  title: 'Forms/RadioGroup',
  component: RadioGroup,
} satisfies Meta<typeof RadioGroup>;

export default meta;

type Story = StoryObj<typeof meta>;

function Option({
  label,
  disabled = false,
}: {
  label: string;
  disabled?: boolean;
}) {
  return (
    <FieldItem disabled={disabled}>
      <RadioGroupItem value={label} />
      <FieldLabel>{label}</FieldLabel>
    </FieldItem>
  );
}

export const Default: Story = {
  render: () => (
    <Field className="w-72">
      <FieldTitle>Pace</FieldTitle>
      <RadioGroup defaultValue="Slow">
        <Option label="Slow" />
        <Option label="Steady" />
        <Option label="Fast" />
      </RadioGroup>
    </Field>
  ),
};

export const Disabled: Story = {
  render: () => (
    <Field className="w-72">
      <FieldTitle>Sound</FieldTitle>
      <RadioGroup defaultValue="On">
        <Option label="On" />
        <Option label="Off (disabled)" disabled />
      </RadioGroup>
    </Field>
  ),
};

export const Invalid: Story = {
  render: () => (
    <Field className="w-72" invalid>
      <FieldTitle>Place</FieldTitle>
      <RadioGroup>
        <Option label="Harbor" />
        <Option label="Lighthouse" />
      </RadioGroup>
      <FieldError>Pick one.</FieldError>
    </Field>
  ),
};
