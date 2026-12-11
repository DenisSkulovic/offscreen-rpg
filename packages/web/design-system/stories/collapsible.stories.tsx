import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@offscreen/design-system';

const meta = {
  title: 'Core/Collapsible',
  component: Collapsible,
} satisfies Meta<typeof Collapsible>;

export default meta;

type Story = StoryObj<typeof meta>;

export const FieldNotes: Story = {
  render: () => (
    <Collapsible className="w-80">
      <CollapsibleTrigger
        render={<Button variant="ghost" className="w-full justify-between" />}
      >
        Shoreline survey notes
      </CollapsibleTrigger>
      <CollapsibleContent className="px-1 pt-2 text-sm text-muted-foreground">
        Fishing nets inspected near the north cove. No storm damage this season.
      </CollapsibleContent>
    </Collapsible>
  ),
};
