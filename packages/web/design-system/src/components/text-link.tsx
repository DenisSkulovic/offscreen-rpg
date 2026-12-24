'use client';

import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cn } from 'cn';

/** A link inside text; `render` takes the host's link element (DS-45). */
function TextLink({
  className,
  render,
  ...props
}: useRender.ComponentProps<'a'>) {
  return useRender({
    defaultTagName: 'a',
    props: mergeProps<'a'>(
      {
        className: cn(
          'inline-block min-h-6 rounded-sm text-link underline underline-offset-4 wrap-anywhere hover:decoration-2',
          className,
        ),
      },
      props,
    ),
    render,
    state: {
      slot: 'text-link',
    },
  });
}

export { TextLink };
