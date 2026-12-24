import type { Meta, StoryObj } from '@storybook/react-vite';
import { TextLink } from '@offscreen/design-system';

const meta = {
  title: 'Core/TextLink',
  component: TextLink,
} satisfies Meta<typeof TextLink>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <div className="w-64">
      <TextLink href="/stories/lighthouse">The lighthouse keeper</TextLink>
      <p>
        Your membership is paid until May. See{' '}
        <TextLink href="/billing">billing</TextLink> for details.
      </p>
    </div>
  ),
};
