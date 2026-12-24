import type { ReactNode, Ref } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@offscreen/design-system';

interface PickerWindowProps {
  trigger: string;
  triggerRef?: Ref<HTMLButtonElement>;
  title: string;
  /** Mounted at each opening, so what it holds starts afresh. */
  children: ReactNode;
}

/** The wide window every New Story picker opens; it scrolls inside at any height. */
export function PickerWindow({
  trigger,
  triggerRef,
  title,
  children,
}: PickerWindowProps) {
  return (
    <Dialog>
      <DialogTrigger ref={triggerRef} render={<Button variant="outline" />}>
        {trigger}
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
