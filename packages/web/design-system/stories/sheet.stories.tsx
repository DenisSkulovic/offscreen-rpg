import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@offscreen/design-system';

const meta = {
  title: 'Core/Sheet',
  component: Sheet,
} satisfies Meta<typeof Sheet>;

export default meta;

type Story = StoryObj<typeof meta>;

export const RoutePanel: Story = {
  render: () => (
    <Sheet>
      <SheetTrigger render={<Button variant="outline" />}>
        Open route panel
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Ferry schedule</SheetTitle>
          <SheetDescription>
            Next departures from the harbor toward the island and the
            lighthouse.
          </SheetDescription>
        </SheetHeader>
        <p className="px-4 text-sm text-muted-foreground">
          Boarding closes ten minutes before each lift.
        </p>
      </SheetContent>
    </Sheet>
  ),
};
