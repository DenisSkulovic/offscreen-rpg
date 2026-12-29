import { RouterContext } from 'next/dist/shared/lib/router-context.shared-runtime';
import mitt from 'next/dist/shared/lib/mitt';
import { createElement, type ReactNode } from 'react';
import { vi } from 'vitest';

/** What a followed link asks the router for. Outside Next's build, `Link` needs a router above it. */
export const navigate = vi.fn<(address: string) => void>();
const unused = () => undefined;
const router = {
  route: '',
  pathname: '',
  query: {},
  asPath: '',
  basePath: '',
  isLocaleDomain: false,
  isFallback: false,
  isReady: true,
  isPreview: false,
  events: mitt(),
  push: (address: string) => {
    navigate(address);
    return Promise.resolve(true);
  },
  replace: () => Promise.resolve(true),
  prefetch: () => Promise.resolve(),
  reload: unused,
  back: unused,
  forward: unused,
  beforePopState: unused,
};

export function WithRouter({ children }: { children: ReactNode }) {
  return createElement(RouterContext.Provider, { value: router }, children);
}

/** Answers the question asked before a change in doubt is left. */
export const onLeaveQuestion = (answer: boolean) => {
  navigate.mockClear();
  // happy-dom has no `confirm` of its own.
  const question = vi.fn(() => answer);
  vi.stubGlobal('confirm', question);
  return question;
};
