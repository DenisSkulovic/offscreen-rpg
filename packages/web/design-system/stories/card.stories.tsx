import type { Meta, StoryObj } from '@storybook/react-vite';
import { Card, CardContent, CardHeader } from '@offscreen/design-system';

const meta = {
  title: 'Core/Card',
  component: Card,
} satisfies Meta<typeof Card>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <Card className="w-80">
      <CardHeader>
        <p className="text-base font-medium leading-snug">Coastal survey</p>
        <p className="text-sm text-muted-foreground">
          Notes from a recent walk between the harbor and the lighthouse.
        </p>
      </CardHeader>
      <CardContent>
        <p className="text-sm">
          The tide pools remain busy along the north shore. Travelers report
          steady ferry service at each landing.
        </p>
      </CardContent>
    </Card>
  ),
};
