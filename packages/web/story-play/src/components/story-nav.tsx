import type { ReactNode } from 'react';

/** The links between the pages of a story (SPW-4, SPW-30). */
export function StoryNav({ children }: { children: ReactNode }) {
  return (
    <nav aria-label="Story" className="flex flex-wrap gap-4">
      {children}
    </nav>
  );
}
