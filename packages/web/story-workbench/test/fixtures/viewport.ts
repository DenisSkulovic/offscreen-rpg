declare global {
  interface Window {
    happyDOM: { setViewport(viewport: { width: number }): void };
  }
}

export const setWidth = (width: number) => {
  window.happyDOM.setViewport({ width });
  window.dispatchEvent(new Event('resize'));
};
