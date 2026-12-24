import Link from 'next/link';
import type { ReactNode } from 'react';
import { PageHeader } from '@offscreen/design-system';
import { Loading } from './read-states';

export interface ControlShellProps {
  environment: string;
  children: ReactNode;
}

export function ControlShell({ environment, children }: ControlShellProps) {
  return (
    <>
      <header className="mx-auto flex w-full max-w-4xl flex-wrap items-baseline gap-3 border-b p-4">
        <Link href="/control" className="font-semibold">
          Offscreen Control
        </Link>
        <span className="text-sm text-muted-foreground">
          Local development only · {environment}
        </span>
      </header>
      {children}
    </>
  );
}

/** Shown instead of any Control content when admission could not be checked. */
export function ControlUnavailable() {
  return (
    <main className="mx-auto w-full max-w-xl space-y-4 p-4">
      <h1 className="text-xl font-semibold">Offscreen Control</h1>
      <p role="alert">Control is unavailable right now. Reload to try again.</p>
    </main>
  );
}

/** Shown while a Control page asks the API whether it may open. */
export function ControlLoading() {
  return (
    <main className="mx-auto w-full max-w-4xl space-y-4 p-4">
      <PageHeader title="Offscreen Control" />
      <Loading what="Control" className="h-24 w-full" />
    </main>
  );
}
