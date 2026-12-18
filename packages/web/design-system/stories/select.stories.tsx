import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@offscreen/design-system';

const meta = {
  title: 'Core/Select',
  component: SelectTrigger,
} satisfies Meta<typeof SelectTrigger>;

export default meta;

type Story = StoryObj<typeof meta>;

const OPTIONS = [
  { value: 'one', label: 'Option one' },
  { value: 'two', label: 'Option two' },
  { value: 'three', label: 'Option three' },
];

const DEFAULT_OPTIONS = OPTIONS.slice(0, 2);

function OptionSelect({
  options = DEFAULT_OPTIONS,
  disabledValue,
  disabled,
  invalid,
  alignItemWithTrigger,
}: {
  options?: typeof OPTIONS;
  disabledValue?: string;
  disabled?: boolean;
  invalid?: boolean;
  alignItemWithTrigger?: boolean;
}) {
  const [selected, setSelected] = useState<string | null>('one');

  return (
    <div className="flex flex-col items-center gap-2">
      <Select
        items={options}
        value={selected}
        onValueChange={(value) => {
          setSelected(value);
        }}
        disabled={disabled}
      >
        <SelectTrigger
          aria-label="Option"
          aria-invalid={invalid}
          className="w-48"
        >
          <SelectValue placeholder="Pick one" />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={alignItemWithTrigger}>
          {options.map((option) => (
            <SelectItem
              key={option.value}
              value={option.value}
              disabled={option.value === disabledValue}
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-sm text-muted-foreground">
        Selected: <span data-testid="select-selected-id">{selected}</span>
      </p>
    </div>
  );
}

export const Default: Story = {
  render: () => <OptionSelect options={OPTIONS} disabledValue="three" />,
};

export const Disabled: Story = {
  render: () => <OptionSelect disabled />,
};

export const Invalid: Story = {
  render: () => <OptionSelect invalid />,
};

// Opens below the trigger, so the popup animates: the reduced-motion control.
export const Animated: Story = {
  render: () => <OptionSelect alignItemWithTrigger={false} />,
};
