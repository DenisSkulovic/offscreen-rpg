import { expect, vi } from 'vitest';

/**
 * Watches the two ways a rendered document could reach the network without an element showing it.
 * A request handler cannot serve here: what is proven is that nothing asks at all.
 */
export function watchLoading() {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(''));
  if (typeof globalThis.Image !== 'undefined') {
    vi.spyOn(globalThis, 'Image').mockImplementation(function MockImage() {
      return document.createElement('img');
    });
  }
}

export function expectNothingLoaded() {
  expect(document.querySelector('script, img, iframe')).toBeNull();
  expect(globalThis.fetch).not.toHaveBeenCalled();
  if (typeof globalThis.Image !== 'undefined') {
    expect(globalThis.Image).not.toHaveBeenCalled();
  }
}
