import type { Meta, StoryObj } from '@storybook/react-vite';
import { DefectNotice } from '@offscreen/design-system';
import { spyOn } from 'storybook/test';

const meta = {
  title: 'Feedback/DefectNotice',
  component: DefectNotice,
  args: {
    title: 'This text cannot be shown.',
    error: new Error('A defect made up for this story.'),
  },
  // The story shows the notice; its report would count as a failure of the story.
  beforeEach: () => {
    spyOn(window, 'reportError').mockReturnValue(undefined);
  },
  render: (args) => (
    <div className="w-80">
      <DefectNotice {...args} />
    </div>
  ),
} satisfies Meta<typeof DefectNotice>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
