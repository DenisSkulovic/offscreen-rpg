'use client';

import { Button } from '@offscreen/design-system';
import { formatMicrousd } from '../story-text';

export interface PaidButtonProps {
  label: string;
  /** The maximum the story view reports for this control. */
  maximum: string;
  disabled: boolean;
  onSend: () => void;
}

/** One consent control: it shows the maximum, and the click is the consent. */
export function PaidButton({
  label,
  maximum,
  disabled,
  onSend,
}: PaidButtonProps) {
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        variant="outline"
        className="h-auto min-h-8 py-1 text-left whitespace-normal"
        disabled={disabled}
        onClick={onSend}
      >
        {label}
      </Button>
      <span className="text-muted-foreground text-xs">
        {`Draws at most ${formatMicrousd(maximum)} from your sponsored allowance.`}
      </span>
    </div>
  );
}
