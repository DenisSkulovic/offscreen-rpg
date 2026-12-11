import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
} from '@offscreen/design-system';

const meta = {
  title: 'Core/AlertDialog',
  component: AlertDialog,
} satisfies Meta<typeof AlertDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

function DiscardDraftDemo() {
  const [open, setOpen] = useState(false);
  const [discarded, setDiscarded] = useState(0);

  return (
    <div className="flex flex-col items-center gap-2">
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogTrigger render={<Button variant="outline" />}>
          Discard draft
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this draft journal?</AlertDialogTitle>
            <AlertDialogDescription>
              Unsaved entries about the river crossing will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setDiscarded((count) => count + 1);
                setOpen(false);
              }}
            >
              Discard draft
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <p data-testid="discard-count" className="text-sm text-muted-foreground">
        Discarded {discarded}
      </p>
    </div>
  );
}

export const DiscardDraft: Story = {
  render: () => <DiscardDraftDemo />,
};
