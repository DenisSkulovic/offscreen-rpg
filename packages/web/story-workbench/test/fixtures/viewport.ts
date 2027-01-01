import { vi } from 'vitest';

declare global {
  interface Window {
    happyDOM: { setViewport(viewport: { width: number }): void };
  }
}

export const setWidth = (width: number) => {
  window.happyDOM.setViewport({ width });
  window.dispatchEvent(new Event('resize'));
};

/**
 * happy-dom does no layout: the panel group waits for a non-zero width, and it takes the order of
 * its parts from where they stand, which here is what their `order` classes say.
 */
export const stubPanelLayout = () => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(
    function (this: HTMLElement) {
      if (this.classList.contains('-order-1')) {
        return -1;
      }
      const documentsFirst = this.parentElement?.classList.contains(
        '[&>#workbench-documents-panel]:-order-2',
      );
      return documentsFirst && this.id === 'workbench-documents-panel' ? -2 : 0;
    },
  );
};
