import type { ComponentProps } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from 'cn';

function Spinner({ className, ...props }: ComponentProps<'svg'>) {
  return (
    <Loader2
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn('size-4 animate-spin', className)}
      {...props}
    />
  );
}

export { Spinner };
