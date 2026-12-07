import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Button,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@offscreen/design-system';

const meta = {
  title: 'Core/Tooltip',
  component: Tooltip,
} satisfies Meta<typeof Tooltip>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Hint: Story = {
  render: () => (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={<Button variant="outline" />}>
          Inspect chitin
        </TooltipTrigger>
        <TooltipContent>
          Durability fair; no fresh gouges from cliff racers.
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  ),
};
