import { useMemo, useSyncExternalStore } from 'react';
import { navigate } from './fixtures/router';

/*
 * Next's App Router keeps `useSearchParams` in step with native `history.pushState` and
 * `history.replaceState`. Without a router mounted, this module does the same for the tests.
 */
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

const pushState = window.history.pushState.bind(window.history);
const replaceState = window.history.replaceState.bind(window.history);
window.history.pushState = (...args) => {
  pushState(...args);
  notifyListeners();
};
window.history.replaceState = (...args) => {
  replaceState(...args);
  notifyListeners();
};
window.addEventListener('popstate', notifyListeners);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSearchParams(): URLSearchParams {
  const search = useSyncExternalStore(subscribe, () => window.location.search);
  return useMemo(() => new URLSearchParams(search), [search]);
}

/** Only `push`, which is all Control asks of the router. */
export function useRouter() {
  return useMemo(() => ({ push: navigate }), []);
}
