import { useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
} from '@offscreen/design-system';

const meta = {
  title: 'Core/Combobox',
  component: ComboboxInput,
} satisfies Meta<typeof ComboboxInput>;

export default meta;

type Story = StoryObj<typeof meta>;

const COLOR_LABELS: Record<string, string> = {
  red: 'Red',
  blue: 'Blue',
  green: 'Green',
};
const COLORS = Object.keys(COLOR_LABELS);
const colorLabel = (id: string) => COLOR_LABELS[id] ?? id;

function ColorList() {
  return (
    <ComboboxList>
      {(id: string) => (
        <ComboboxItem key={id} value={id}>
          {colorLabel(id)}
        </ComboboxItem>
      )}
    </ComboboxList>
  );
}

function ColorPicker() {
  const [color, setColor] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-center gap-2">
      <Combobox
        items={COLORS}
        itemToStringLabel={colorLabel}
        value={color}
        onValueChange={(value) => {
          setColor(value);
        }}
      >
        <ComboboxInput
          aria-label="Color"
          groupClassName="w-64"
          triggerLabel="Open color list"
          clearLabel="Clear selection"
          showClear
          placeholder="Pick a color"
        />
        <ComboboxContent>
          <ComboboxEmpty>No colors found</ComboboxEmpty>
          <ColorList />
        </ComboboxContent>
      </Combobox>
      <p className="text-sm text-muted-foreground">
        Selected:{' '}
        <span data-testid="combobox-selected-id">{color ?? 'none'}</span>
      </p>
    </div>
  );
}

export const Default: Story = {
  render: () => <ColorPicker />,
};

export const Disabled: Story = {
  render: () => (
    <Combobox items={COLORS} itemToStringLabel={colorLabel} disabled>
      <ComboboxInput
        aria-label="Color"
        groupClassName="w-64"
        triggerLabel="Open color list"
        disabled
        placeholder="Pick a color"
      />
      <ComboboxContent>
        <ColorList />
      </ComboboxContent>
    </Combobox>
  ),
};

function ColorChips() {
  const anchorRef = useRef<HTMLDivElement | null>(null);

  return (
    <Combobox
      multiple
      items={COLORS}
      itemToStringLabel={colorLabel}
      defaultValue={['red', 'blue']}
    >
      <ComboboxChips ref={anchorRef} className="w-64">
        <ComboboxValue>
          {(value: string[]) =>
            value.map((item) => (
              <ComboboxChip key={item} removeLabel="Remove color">
                {colorLabel(item)}
              </ComboboxChip>
            ))
          }
        </ComboboxValue>
        <ComboboxChipsInput aria-label="Colors" placeholder="Add a color" />
      </ComboboxChips>
      <ComboboxContent anchor={anchorRef}>
        <ComboboxEmpty>No colors found</ComboboxEmpty>
        <ColorList />
      </ComboboxContent>
    </Combobox>
  );
}

export const Chips: Story = {
  render: () => <ColorChips />,
};
