import type { Meta, StoryObj } from '@storybook/react-vite';
import { DocumentViewer } from '@offscreen/document-viewer';
import { DIRECTIONS, PARTS, PLAIN } from '../test/fixtures/documents';

const meta = {
  title: 'Document Viewer/Document',
  component: DocumentViewer,
  args: {
    label: 'Document',
    mode: 'markdown',
    headingLevel: 1,
    state: 'ready',
  },
  decorators: [
    (Story) => (
      <div className="w-96">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DocumentViewer>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Parts: Story = { args: { body: PARTS } };

export const Directions: Story = { args: { body: DIRECTIONS } };

export const PlainText: Story = { args: { body: PLAIN, mode: 'text' } };
