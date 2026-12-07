import type { ComponentProps } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from 'cn';

/**
 * Decorative by default: it announces nothing and has no name. A caller that
 * owns a real loading state names it with `aria-label` or `aria-labelledby`,
 * which also exposes it as a status. Pass `role` to override.
 */
function Spinner({ className, ...props }: ComponentProps<'svg'>) {
  const named =
    props['aria-label'] !== undefined || props['aria-labelledby'] !== undefined;
  return (
    <Loader2
      data-slot="spinner"
      {...(named ? { role: 'status' } : { 'aria-hidden': true })}
      className={cn('size-4 motion-safe:animate-spin', className)}
      {...props}
    />
  );
}

export { Spinner };
