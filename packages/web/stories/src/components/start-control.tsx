import { Button } from '@offscreen/design-system';

/** The start control; its polite region says when the start is being sent. No amount is shown (STW-34). */
export function StartControl({
  label,
  sending,
  blocked,
  disabled,
}: Readonly<{
  label: string;
  sending: boolean;
  blocked: boolean;
  disabled: boolean;
}>) {
  const text = sending ? 'Starting your story.' : '';
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        type="submit"
        aria-describedby="start-status"
        disabled={disabled || sending || blocked}
      >
        {label}
      </Button>
      <p id="start-status" role="status" className="text-sm">
        {text}
      </p>
    </div>
  );
}
