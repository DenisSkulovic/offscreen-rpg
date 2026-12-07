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
        <p className="text-base font-medium leading-snug">Vvardenfell survey</p>
        <p className="text-sm text-muted-foreground">
          Notes from a recent walk between Seyda Neen and Balmora.
        </p>
      </CardHeader>
      <CardContent>
        <p className="text-sm">
          Kwama egg mines remain active along the Odai. Travelers report stable
          silt strider service at each staging post.
        </p>
      </CardContent>
    </Card>
  ),
};
