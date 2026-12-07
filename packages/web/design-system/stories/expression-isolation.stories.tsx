import type { Meta, StoryObj } from '@storybook/react-vite';
import { ExpressionIsolationFixture } from './fixtures/expression-isolation';

const meta = {
  title: 'Composition/Expression Isolation',
  component: ExpressionIsolationFixture,
  parameters: { layout: 'padded' },
  // The maintained browser proof runs the only axe scan in this iframe.
  globals: { a11y: { manual: true } },
  decorators: [
    (Story) => (
      <main>
        <h1 className="sr-only">Expression isolation</h1>
        <Story />
      </main>
    ),
  ],
} satisfies Meta<typeof ExpressionIsolationFixture>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { initialAppearance: 'warm' } };
export const Cold: Story = { args: { initialAppearance: 'cold' } };
export const NoArt: Story = { args: { initialAppearance: 'no-art' } };
export const Conflict: Story = { args: { initialAppearance: 'conflict' } };
