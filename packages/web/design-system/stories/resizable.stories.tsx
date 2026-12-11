import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@offscreen/design-system';

const meta = {
  title: 'Core/Resizable',
  component: ResizablePanelGroup,
} satisfies Meta<typeof ResizablePanelGroup>;

export default meta;

type Story = StoryObj<typeof meta>;

export const SidePanel: Story = {
  args: { orientation: 'horizontal' },
  render: (args) => (
    <ResizablePanelGroup
      {...args}
      className="h-48 w-[min(36rem,90vw)] rounded-lg border"
    >
      <ResizablePanel
        id="notes"
        collapsible
        collapsedSize="0%"
        minSize="20%"
        defaultSize="30%"
      >
        <div className="p-4 text-sm text-muted-foreground">Notes</div>
      </ResizablePanel>
      <ResizableHandle aria-label="Resize notes panel" withHandle />
      <ResizablePanel id="passage">
        <div className="p-4 text-sm">The current passage.</div>
      </ResizablePanel>
    </ResizablePanelGroup>
  ),
};
