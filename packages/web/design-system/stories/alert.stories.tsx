import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Button,
} from '@offscreen/design-system';
import { AlertCircle } from 'lucide-react';

const meta = {
  title: 'Feedback/Alert',
  component: Alert,
  argTypes: {
    variant: {
      control: 'select',
      options: ['default', 'destructive'],
    },
  },
} satisfies Meta<typeof Alert>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <Alert className="max-w-md" role="status" aria-live="polite">
      <AlertTitle>Heads up</AlertTitle>
      <AlertDescription>
        You can adjust settings any time from your profile.
      </AlertDescription>
    </Alert>
  ),
};

export const Destructive: Story = {
  render: () => (
    <Alert variant="destructive" className="max-w-md" role="alert">
      <AlertCircle aria-hidden />
      <AlertTitle>Payment failed</AlertTitle>
      <AlertDescription>
        Check your card details and try again.
      </AlertDescription>
    </Alert>
  ),
};

export const WithAction: Story = {
  render: () => (
    <Alert className="max-w-md" role="status">
      <AlertTitle>Update available</AlertTitle>
      <AlertDescription>A newer version is ready to install.</AlertDescription>
      <AlertAction>
        <Button size="sm" variant="outline">
          Install
        </Button>
      </AlertAction>
    </Alert>
  ),
};
