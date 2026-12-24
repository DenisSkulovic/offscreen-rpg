import type { ComponentProps, ReactNode } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';

const pageVariants = cva(
  'mx-auto w-full space-y-6 px-4 py-8 sm:px-6 sm:py-12',
  {
    variants: {
      width: {
        form: 'max-w-xl',
        prose: 'max-w-prose',
        wide: 'max-w-5xl',
        full: '',
      },
    },
  },
);

type PageProps = ComponentProps<'main'> & {
  width: NonNullable<VariantProps<typeof pageVariants>['width']>;
};

/** The one `main` of a page (DS-46). */
function Page({ className, width, ...props }: PageProps) {
  return (
    <main
      data-slot="page"
      className={cn(pageVariants({ width }), className)}
      {...props}
    />
  );
}

type PageHeaderProps = Omit<ComponentProps<'header'>, 'title' | 'children'> & {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
};

/** The one `h1` of a page, with what introduces it and what can be done (DS-47). */
function PageHeader({
  className,
  title,
  description,
  actions,
  ...props
}: PageHeaderProps) {
  return (
    <header
      data-slot="page-header"
      className={cn(
        'flex flex-wrap items-center justify-between gap-3',
        className,
      )}
      {...props}
    >
      <div className="min-w-0 space-y-1">
        <h1
          data-slot="page-header-title"
          className="text-2xl font-semibold wrap-anywhere"
        >
          {title}
        </h1>
        {description !== undefined && (
          <p
            data-slot="page-header-description"
            className="text-muted-foreground"
          >
            {description}
          </p>
        )}
      </div>
      {actions !== undefined && (
        <div
          data-slot="page-header-actions"
          className="flex flex-wrap items-center gap-2"
        >
          {actions}
        </div>
      )}
    </header>
  );
}

export { Page, PageHeader };
