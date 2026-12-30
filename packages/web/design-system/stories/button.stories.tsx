import type { Meta, StoryObj } from '@storybook/react-vite';
import { RefreshCw } from 'lucide-react';
import { Button } from '@offscreen/design-system';

const meta = {
  title: 'Core/Button',
  component: Button,
  argTypes: {
    variant: {
      control: 'select',
      options: [
        'default',
        'outline',
        'secondary',
        'ghost',
        'destructive',
        'link',
      ],
    },
    size: {
      control: 'select',
      options: [
        'default',
        'xs',
        'sm',
        'lg',
        'touch',
        'choice',
        'icon',
        'icon-xs',
        'icon-sm',
        'icon-lg',
      ],
    },
  },
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Variants: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="default">Default</Button>
      <Button variant="outline">Outline</Button>
      <Button variant="secondary">Secondary</Button>
      <Button variant="ghost">Ghost</Button>
      <Button variant="destructive">Destructive</Button>
      <Button variant="link">Link</Button>
    </div>
  ),
};

export const Disabled: Story = {
  args: {
    children: 'Disabled',
    disabled: true,
  },
};

export const Pending: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Button pending>Subscribe</Button>
      <Button pending variant="outline">
        <RefreshCw data-icon="inline-start" />
        Refresh
      </Button>
      <Button pending variant="outline" size="icon" aria-label="Refresh">
        <RefreshCw />
      </Button>
    </div>
  ),
};

export const Touch: Story = {
  render: () => (
    <div className="flex w-64 flex-col items-start gap-2">
      <Button size="touch">Short</Button>
      <Button size="touch" variant="outline">
        Ask the ferry keeper why the lamp has been dark since the storm
      </Button>
    </div>
  ),
};

export const Choice: Story = {
  render: () => (
    <div className="flex w-64 flex-col gap-2">
      <Button size="choice" variant="outline">
        Wait
      </Button>
      <Button size="choice" variant="outline">
        Ask the ferry keeper why the lamp has been dark since the storm
      </Button>
      <Button size="choice" variant="outline" pending>
        Row out to the lighthouse alone before the tide turns
      </Button>
    </div>
  ),
};

export const Tones: Story = {
  render: () => (
    <div className="flex w-72 flex-col gap-3">
      {(
        [
          ['plain', 'talk', 'Ask who tends the lamp'],
          ['red', 'combat', 'Draw your blade'],
          ['amber', 'trade', 'Offer the silver ring'],
          ['green', 'rest', 'Sleep beneath the willows'],
          ['teal', 'travel', 'Take the coast road'],
          ['blue', 'search', 'Search the drowned chapel'],
          ['violet', 'mystery', 'Read the unsigned letter'],
        ] as const
      ).map(([tone, sign, words]) => (
        <Button
          key={words}
          size="choice"
          variant="outline"
          tone={tone}
          sign={sign}
          glow={tone === 'red' || tone === 'violet'}
        >
          {words}
        </Button>
      ))}
      <Button size="choice" variant="outline" tone="teal" sign="craft" disabled>
        Mend the torn sail
      </Button>
    </div>
  ),
};
