import type { Meta, StoryObj } from '@storybook/react-vite';
import { NeutralComposition } from './fixtures/neutral-composition';

const meta = {
  title: 'Composition/Neutral',
  component: NeutralComposition,
  parameters: { layout: 'padded' },
  // The maintained browser proof runs the only axe scan in this iframe.
  globals: { a11y: { manual: true } },
  decorators: [
    (Story) => (
      // Story-only sentinel: an arbitrary-value utility used nowhere in
      // production source, so it must never appear in a host build.
      <main data-testid="story-sentinel" className="bg-[rgb(19,87,155)]/10 p-4">
        <h1 className="sr-only">Neutral composition</h1>
        <Story />
      </main>
    ),
  ],
} satisfies Meta<typeof NeutralComposition>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
