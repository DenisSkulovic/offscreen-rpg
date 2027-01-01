// What a person needs from every page: no barrier, no sideways scroll, and every control in
// the Tab order once.
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';

/** The rules a page breaks, whatever their impact: axe calls a missing heading or landmark moderate. */
export async function readBarriers(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.map(
    ({ id, nodes }) => `${id}: ${nodes.map((n) => n.html).join(' ')}`,
  );
}

/** How far the page, or an open dialog, is wider than its window, in pixels. */
export const readOverflow = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    // A dialog floats above the page, so one that is too wide does not widen it.
    const floating = [...document.querySelectorAll('[role="dialog"]')].map(
      (dialog) => {
        const { left, right } = dialog.getBoundingClientRect();
        const inside = dialog.scrollWidth - dialog.clientWidth;
        return Math.max(-left, right - clientWidth, inside);
      },
    );
    return Math.max(0, scrollWidth - clientWidth, ...floating);
  });

/** The words that stand on more than one line because their place is too narrow. */
export const readBrokenWords = (places: Locator): Promise<string[]> =>
  places.evaluateAll((elements) =>
    elements.flatMap((element) => {
      const broken: string[] = [];
      const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const text = texts.currentNode;
        for (const { 0: word, index } of (text.textContent ?? '').matchAll(
          /\S+/g,
        )) {
          const range = document.createRange();
          range.setStart(text, index);
          range.setEnd(text, index + word.length);
          if (range.getClientRects().length > 1) {
            broken.push(word);
          }
        }
      }
      return broken;
    }),
  );

/** Marks each control a person can operate with its index; a radio group is one stop. */
const markControls = (page: Page): Promise<number> =>
  page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const groups = new Set<string>();
    // An open dialog keeps the focus: the page behind it is out of reach.
    const reachable = document.querySelector('[role="dialog"]') ?? document;
    const controls = [
      ...reachable.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, [tabindex="0"]',
      ),
    ].filter((element) => {
      // Base UI keeps hidden form inputs with a tabindex of -1 beside its own controls.
      if (
        element.matches(':disabled, [tabindex="-1"]') ||
        !element.checkVisibility()
      ) {
        return false;
      }
      if (!(element instanceof HTMLInputElement) || element.type !== 'radio') {
        return true;
      }
      const checked = document.querySelector(
        `input[name="${element.name}"]:checked`,
      );
      if ((checked && checked !== element) || groups.has(element.name)) {
        return false;
      }
      groups.add(element.name);
      return true;
    });
    controls.forEach((element, index) => {
      element.dataset.e2eTab = String(index);
    });
    return controls.length;
  });

/** The marked controls Tab does not reach, and those it reaches more than once. */
export async function readTabFaults(page: Page): Promise<string[]> {
  const count = await markControls(page);
  const reached: string[] = [];
  // The walk may begin mid-page and pass through the document once when it wraps.
  for (let step = 0; step < count + 2 && reached.length < count; step += 1) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(async () => {
      const read = () =>
        document.activeElement instanceof HTMLElement
          ? document.activeElement.dataset.e2eTab
          : undefined;
      // A dialog's focus guard is no control: it hands the focus on within a frame or two.
      for (let frame = 0; frame < 3 && read() === undefined; frame += 1) {
        await new Promise(requestAnimationFrame);
      }
      return read();
    });
    if (stop !== undefined) {
      reached.push(stop);
    }
  }
  const expected = Array.from({ length: count }, (_, index) => String(index));
  return [
    ...expected
      .filter((stop) => !reached.includes(stop))
      .map((stop) => `control ${stop} is not reached`),
    ...reached
      .filter((stop, index) => reached.indexOf(stop) !== index)
      .map((stop) => `control ${stop} is reached twice`),
  ];
}
