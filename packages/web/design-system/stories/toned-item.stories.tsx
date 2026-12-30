import type { Meta, StoryObj } from '@storybook/react-vite';
import { TonedItem } from '@offscreen/design-system';

const meta = {
  title: 'Core/TonedItem',
  component: TonedItem,
} satisfies Meta<typeof TonedItem>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Tones: Story = {
  render: () => (
    <ul className="flex w-72 flex-col gap-3">
      {(
        [
          ['plain', 'talk', 'Ask who tends the lamp'],
          ['red', 'combat', 'Draw your blade'],
          ['amber', 'trade', 'Offer the silver ring'],
          ['green', 'rest', 'Sleep beneath the willows'],
          ['teal', 'travel', 'Take the coast road'],
          ['blue', 'search', 'Search the drowned chapel'],
          ['violet', 'mystery', 'Read the unsigned letter'],
          ['plain', 'craft', 'Mend the torn sail'],
        ] as const
      ).map(([tone, sign, words]) => (
        <li key={words}>
          <TonedItem tone={tone} sign={sign} glow={tone === 'red'}>
            {words}
          </TonedItem>
        </li>
      ))}
    </ul>
  ),
};
