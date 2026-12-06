import { useRef } from 'react';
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

export const Default: Story = {
  render: () => (
    <Combobox>
      <ComboboxInput
        className="w-64"
        triggerLabel="Open color list"
        clearLabel="Clear selection"
        showClear
        placeholder="Pick a color"
      />
      <ComboboxContent>
        <ComboboxEmpty>No colors found</ComboboxEmpty>
        <ComboboxList>
          <ComboboxItem value="red">Red</ComboboxItem>
          <ComboboxItem value="blue">Blue</ComboboxItem>
          <ComboboxItem value="green">Green</ComboboxItem>
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  ),
};

export const Disabled: Story = {
  render: () => (
    <Combobox disabled>
      <ComboboxInput
        className="w-64"
        triggerLabel="Open color list"
        disabled
        placeholder="Pick a color"
      />
      <ComboboxContent>
        <ComboboxList>
          <ComboboxItem value="red">Red</ComboboxItem>
          <ComboboxItem value="blue">Blue</ComboboxItem>
          <ComboboxItem value="green">Green</ComboboxItem>
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  ),
};

function ColorChips() {
  const anchorRef = useRef<HTMLDivElement | null>(null);

  return (
    <Combobox multiple defaultValue={['red', 'blue']}>
      <ComboboxChips ref={anchorRef} className="w-64">
        <ComboboxValue>
          {(value: string[]) =>
            value.map((item) => (
              <ComboboxChip key={item} value={item} removeLabel="Remove color">
                {item === 'red'
                  ? 'Red'
                  : item === 'blue'
                    ? 'Blue'
                    : item === 'green'
                      ? 'Green'
                      : item}
              </ComboboxChip>
            ))
          }
        </ComboboxValue>
        <ComboboxChipsInput placeholder="Add a color" />
      </ComboboxChips>
      <ComboboxContent anchor={anchorRef}>
        <ComboboxEmpty>No colors found</ComboboxEmpty>
        <ComboboxList>
          <ComboboxItem value="red">Red</ComboboxItem>
          <ComboboxItem value="blue">Blue</ComboboxItem>
          <ComboboxItem value="green">Green</ComboboxItem>
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

export const Chips: Story = {
  render: () => <ColorChips />,
};
