import Link from 'next/link';
import type { ReactNode } from 'react';

interface ControlShellProps {
  environment: string;
  children: ReactNode;
}

/** The header of every Control page, around the page (ADW-27). */
export function ControlShell({ environment, children }: ControlShellProps) {
  return (
    <>
      <header className="mx-auto flex w-full max-w-5xl flex-wrap items-baseline gap-3 border-b p-4 sm:px-6">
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
