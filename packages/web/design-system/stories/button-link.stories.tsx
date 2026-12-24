import type { Meta, StoryObj } from '@storybook/react-vite';
import { ButtonLink } from '@offscreen/design-system';

const meta = {
  title: 'Core/ButtonLink',
  component: ButtonLink,
} satisfies Meta<typeof ButtonLink>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Variants: Story = {
  render: () => (
    <div className="flex w-64 flex-wrap items-center gap-2">
      <ButtonLink href="/stories/new">New story</ButtonLink>
      <ButtonLink href="/stories" variant="outline">
        My stories
      </ButtonLink>
      <ButtonLink href="/billing" variant="outline" size="touch">
        See what your membership includes and when it renews
      </ButtonLink>
    </div>
  ),
};
