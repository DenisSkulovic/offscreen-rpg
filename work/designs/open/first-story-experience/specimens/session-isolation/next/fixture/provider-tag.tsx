'use client';
// Observer only: records which incarnation the LAYOUT was last rendered with.
import { createContext, use } from 'react';
const Ctx = createContext<string | null>(null);
export const useLayoutTag = () => use(Ctx);
export function LayoutTag({ tag, children }) {
  return <Ctx value={tag}>{children}</Ctx>;
}
