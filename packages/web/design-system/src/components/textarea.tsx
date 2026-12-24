'use client';

import type { ComponentProps } from 'react';
import { Field as FieldPrimitive } from '@base-ui/react/field';
import { cn } from 'cn';

/** Joins the Field around it: what Base UI links goes to the control, the rest to the element. */
function Textarea({
  className,
  id,
  disabled,
  'aria-describedby': describedBy,
  ...props
}: ComponentProps<'textarea'>) {
  return (
    <FieldPrimitive.Control
      id={id}
      disabled={disabled}
      aria-describedby={describedBy}
      render={
        <textarea
          data-slot="textarea"
          className={cn(
            'flex field-sizing-content min-h-16 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 motion-safe:transition-colors md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40',
            className,
          )}
          {...props}
        />
      }
    />
  );
}

export { Textarea };
