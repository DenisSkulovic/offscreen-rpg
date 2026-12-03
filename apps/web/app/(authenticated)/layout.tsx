import type { ReactNode } from 'react';
import { AppNav } from '@/src/components/app-nav';
import { requireUser } from '@/src/server/session';

export default async function AuthenticatedLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireUser();
  return (
    <>
      <AppNav />
      {children}
    </>
  );
}