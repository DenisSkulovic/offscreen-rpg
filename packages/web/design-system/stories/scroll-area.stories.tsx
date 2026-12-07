import type { Meta, StoryObj } from '@storybook/react-vite';
import { ScrollArea } from '@offscreen/design-system';

const meta = {
  title: 'Core/ScrollArea',
  component: ScrollArea,
} satisfies Meta<typeof ScrollArea>;

export default meta;

type Story = StoryObj<typeof meta>;

const lines = [
  'Kwama queen chamber temperature steady.',
  'Egg miners report clear air shafts.',
  'Guar caravan rested at the fork.',
  'Ashstorm watch ended without incident.',
  'Cantonal inspector signed the manifest.',
  'Brewer delivered comberry draught sample.',
  'Shipmaster logged calm corridor winds.',
  'Pilgrim route marked with fresh paint.',
];

export const LongList: Story = {
  render: () => (
    <ScrollArea className="h-48 w-80 rounded-lg border p-3">
      <ul className="space-y-2 text-sm">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </ScrollArea>
  ),
};
