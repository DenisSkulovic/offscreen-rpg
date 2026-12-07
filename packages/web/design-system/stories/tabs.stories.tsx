import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@offscreen/design-system';

const meta = {
  title: 'Core/Tabs',
  component: Tabs,
} satisfies Meta<typeof Tabs>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TwoPanels: Story = {
  render: () => (
    <Tabs defaultValue="journal" className="w-96">
      <TabsList>
        <TabsTrigger value="journal">Journal</TabsTrigger>
        <TabsTrigger value="map">Map</TabsTrigger>
      </TabsList>
      <TabsContent value="journal">
        <p className="text-sm text-muted-foreground">
          Day 3: Met a trader outside Pelagiad with surplus dreugh wax.
        </p>
      </TabsContent>
      <TabsContent value="map">
        <p className="text-sm text-muted-foreground">
          Coordinates marked: (12, -4) near the Ascadian Isles bridge.
        </p>
      </TabsContent>
    </Tabs>
  ),
};
