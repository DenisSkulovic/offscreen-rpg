import type { Meta, StoryObj } from '@storybook/react-vite';
import { ButtonLink, Page, PageHeader } from '@offscreen/design-system';

const meta = {
  title: 'Core/Page',
  component: Page,
  parameters: { layout: 'fullscreen' },
  args: { width: 'form' },
  argTypes: {
    width: { control: 'select', options: ['form', 'prose', 'wide', 'full'] },
  },
  render: ({ width }) => (
    <Page width={width}>
      <PageHeader
        title="My stories"
        description="Everything you have started, the newest first."
        actions={
          <ButtonLink href="/stories/new" variant="outline">
            New story
          </ButtonLink>
        }
      />
      <p className="rounded-lg border border-border p-4">
        The lamp has been dark since the storm, and the ferry no longer stops at
        the north shore. Nobody in the harbor will say who rowed out last.
      </p>
    </Page>
  ),
} satisfies Meta<typeof Page>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Form: Story = {};

export const Prose: Story = { args: { width: 'prose' } };

export const Wide: Story = { args: { width: 'wide' } };

export const Full: Story = { args: { width: 'full' } };

export const TitleOnly: Story = {
  render: ({ width }) => (
    <Page width={width}>
      <PageHeader title="The lighthouse keeper who never answered the harbor" />
    </Page>
  ),
};
