import type { Meta, StoryObj } from '@storybook/react-vite';
import { ScrollArea } from '@offscreen/design-system';

const meta = {
  title: 'Core/ScrollArea',
  component: ScrollArea,
} satisfies Meta<typeof ScrollArea>;

export default meta;

type Story = StoryObj<typeof meta>;

const lines = [
  'Harbor water temperature steady.',
  'Net menders report clear weather.',
  'Supply cart rested at the fork.',
  'Storm watch ended without incident.',
  'Harbor inspector signed the manifest.',
  'Baker delivered the morning bread.',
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
