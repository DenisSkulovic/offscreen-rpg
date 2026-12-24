import type { ComponentProps, ReactNode } from 'react';

type LoadingProps = ComponentProps<'div'> & {
  label: string;
  /** The skeleton of what is being read. */
  children: ReactNode;
};

/** A region that is still being read: a label for assistive technology around its skeleton (DS-49). */
function Loading({ label, children, ...props }: LoadingProps) {
  return (
    <div role="status" data-slot="loading" {...props}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export { Loading };
