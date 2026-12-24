'use client';

import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import type { VariantProps } from 'class-variance-authority';
import { cn } from 'cn';

import { buttonVariants } from './button';

/** A link that looks like a Button; `render` takes the host's link element (DS-45). */
function ButtonLink({
  className,
  variant,
  size,
  render,
  ...props
}: useRender.ComponentProps<'a'> & VariantProps<typeof buttonVariants>) {
  return useRender({
    defaultTagName: 'a',
    props: mergeProps<'a'>(
      { className: cn(buttonVariants({ variant, size }), className) },
      props,
    ),
    render,
    state: {
      slot: 'button-link',
    },
  });
}

export { ButtonLink };
