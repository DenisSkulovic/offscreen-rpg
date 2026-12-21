'use client';

import { Button } from '@offscreen/design-system';

export interface PaidButtonProps {
  label: string;
  disabled: boolean;
  onSend: () => void;
}

/** One paid control: the click is the participant's agreement; no amount is shown (SPW-5). */
export function PaidButton({ label, disabled, onSend }: PaidButtonProps) {
  return (
    <Button
      variant="outline"
      className="h-auto min-h-8 py-1 text-left whitespace-normal"
      disabled={disabled}
      onClick={onSend}
    >
      {label}
    </Button>
  );
}
