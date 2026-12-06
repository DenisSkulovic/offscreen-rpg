import type { Meta, StoryObj } from '@storybook/react-vite';
import { Label, RadioGroup, RadioGroupItem } from '@offscreen/design-system';

const meta = {
  title: 'Forms/RadioGroup',
  component: RadioGroup,
} satisfies Meta<typeof RadioGroup>;

export default meta;

type Story = StoryObj<typeof meta>;

function OptionRow({
  value,
  id,
  label,
}: {
  value: string;
  id: string;
  label: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <RadioGroupItem value={value} id={id} />
      <Label htmlFor={id}>{label}</Label>
    </div>
  );
}

export const Default: Story = {
  render: () => (
    <RadioGroup defaultValue="a" className="max-w-xs">
      <OptionRow value="a" id="radio-a" label="Option A" />
      <OptionRow value="b" id="radio-b" label="Option B" />
      <OptionRow value="c" id="radio-c" label="Option C" />
    </RadioGroup>
  ),
};

export const Disabled: Story = {
  render: () => (
    <RadioGroup defaultValue="on" className="max-w-xs">
      <OptionRow value="on" id="radio-on" label="On" />
      <div className="flex items-center gap-2">
        <RadioGroupItem value="off" id="radio-off" disabled />
        <Label htmlFor="radio-off">Off (disabled)</Label>
      </div>
    </RadioGroup>
  ),
};

export const Invalid: Story = {
  render: () => (
    <RadioGroup className="max-w-xs">
      <div className="flex items-center gap-2">
        <RadioGroupItem value="x" id="radio-invalid" aria-invalid />
        <Label htmlFor="radio-invalid">Pick one</Label>
      </div>
    </RadioGroup>
  ),
};
