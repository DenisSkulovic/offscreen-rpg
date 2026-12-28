import '../../.storybook/workshop.css';
import { cleanup, render, screen } from '@testing-library/react';
import { DocumentViewer } from '@offscreen/document-viewer';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DIRECTIONS, PARTS } from '../fixtures/documents';
import { must } from '../must';

afterEach(cleanup);

const view = (body: string, mode: 'markdown' | 'text' = 'markdown') =>
  render(
    <div style={{ width: 384 }}>
      <DocumentViewer
        body={body}
        label="Document"
        mode={mode}
        headingLevel={1}
        state="ready"
      />
    </div>,
  );

/** The innermost element that shows the words. */
const at = (words: RegExp) => screen.getByText(words);
const styleOf = (element: Element) => getComputedStyle(element);
const closest = (words: RegExp, tag: string) =>
  must(at(words).closest<HTMLElement>(tag));
const box = (element: Element) => element.getBoundingClientRect();

describe('the parts of a document', () => {
  beforeEach(() => {
    view(PARTS);
  });

  it('DV-22 paragraphs stand apart', () => {
    const first = box(at(/counts the lamps/));
    const second = box(at(/second paragraph/));
    expect(second.top - first.bottom).toBeGreaterThanOrEqual(8);
  });

  it('DV-22 a quote is set in beside a bar', () => {
    const quote = closest(/stair light/, 'blockquote');
    expect(styleOf(quote).borderLeftWidth).toBe('4px');
    expect(box(at(/stair light/)).left).toBeGreaterThan(box(quote).left + 4);
  });

  it('DV-22 code is fixed-width on its own ground', () => {
    for (const code of [at(/^lantern$/), closest(/ring\(bell/, 'pre')]) {
      expect(styleOf(code).fontFamily).toMatch(/mono/i);
      expect(styleOf(code).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    }
  });

  it('DV-22 a heading stands out from the text', () => {
    const text = styleOf(at(/counts the lamps/));
    const heading = styleOf(screen.getByRole('heading', { name: /ledger/ }));
    expect(Number(heading.fontWeight)).toBeGreaterThan(Number(text.fontWeight));
    expect(parseFloat(heading.fontSize)).toBeGreaterThan(
      parseFloat(text.fontSize),
    );
  });

  it('DV-22 two paragraphs of one list item stand apart', () => {
    cleanup();
    view(
      '- The first paragraph of an item.\n\n  Another one of the same item.',
    );
    const first = box(at(/first paragraph/));
    const second = box(at(/Another one/));
    expect(second.top - first.bottom).toBeGreaterThanOrEqual(8);
  });

  it('DV-23 items carry a bullet or a number, and an inner list is indented', () => {
    const outer = closest(/tide turns/, 'li');
    const inner = closest(/for fog/, 'li');
    expect(styleOf(outer).display).toBe('list-item');
    expect(styleOf(outer).listStyleType).toBe('disc');
    expect(styleOf(closest(/Trim the wick/, 'li')).listStyleType).toBe(
      'decimal',
    );
    expect(box(inner).left).toBeGreaterThan(box(outer).left);
  });
});

describe('the direction of a document', () => {
  beforeEach(() => {
    view(DIRECTIONS);
  });

  it('DV-19 a Hebrew paragraph between two English ones runs from right to left', () => {
    expect(styleOf(at(/paragraph before/)).direction).toBe('ltr');
    expect(styleOf(at(/הדלת למגדל/)).direction).toBe('rtl');
    expect(styleOf(at(/paragraph after/)).direction).toBe('ltr');
  });

  it('DV-19 a mixed line goes the way of its first letter', () => {
    expect(styleOf(at(/^Keeper/)).direction).toBe('ltr');
  });

  it('DV-19 DV-24 a bullet or number stands where its item begins', () => {
    for (const words of [/^פעמון/, /^ערפל/, /^פתילה/]) {
      const item = styleOf(closest(words, 'li'));
      expect(item.direction).toBe('rtl');
      expect(parseFloat(item.marginRight)).toBeGreaterThan(0);
      expect(item.marginLeft).toBe('0px');
    }
    expect(styleOf(closest(/^Lamp$/, 'li')).direction).toBe('ltr');
  });

  it('DV-19 DV-24 a quote bar stands where the quoted text begins', () => {
    for (const words of [/השאירו/, /רשימה בתוך/]) {
      const quote = styleOf(closest(words, 'blockquote'));
      expect(quote.borderRightWidth).toBe('4px');
      expect(quote.borderLeftWidth).toBe('0px');
    }
    expect(styleOf(at(/מישהו/)).direction).toBe('rtl');
  });

  it('DV-19 each line of a code block has its own direction', () => {
    expect(styleOf(at(/ring\(bell/)).direction).toBe('ltr');
    expect(styleOf(at(/^צלצל/)).direction).toBe('rtl');
    expect(box(at(/^צלצל/)).top).toBeGreaterThan(
      box(at(/ring\(bell/)).bottom - 1,
    );
  });
});

const HEBREW = 'הדלת למגדל נפתחת לאט '.repeat(20).trim();
const ENGLISH = 'The door to the tower opens slowly '.repeat(20).trim();

/** Where the words of an element are drawn, line by line. */
const drawn = (element: Element) => {
  const range = document.createRange();
  range.selectNodeContents(element);
  return [...range.getClientRects()];
};

describe('a long line', () => {
  it.each([
    ['a code block', 'markdown', `\`\`\`\n${HEBREW}\n\`\`\``, /^הדלת/],
    ['a code block', 'markdown', `\`\`\`\n${ENGLISH}\n\`\`\``, /^The door/],
    ['a plain text', 'text', `one\n${HEBREW}`, /^הדלת/],
    ['a plain text', 'text', `one\n${ENGLISH}`, /^The door/],
    ['a plain text of one line', 'text', HEBREW, /^הדלת/],
    ['a plain text of one line', 'text', ENGLISH, /^The door/],
  ] as const)(
    'DV-17 of %s in %s is all in view: %#',
    (...[, mode, body, words]) => {
      view(body, mode);
      const block = closest(words, 'pre');
      expect(block.scrollWidth).toBeLessThanOrEqual(block.clientWidth);
      for (const line of drawn(at(words))) {
        expect(line.left).toBeGreaterThanOrEqual(box(block).left - 1);
        expect(line.right).toBeLessThanOrEqual(box(block).right + 1);
      }
    },
  );
});

describe('a long word without spaces', () => {
  it.each([
    ['a code block', 'markdown', `\`\`\`\n${'a'.repeat(300)}\n\`\`\``],
    ['a plain text', 'text', `one\n${'a'.repeat(300)}`],
  ] as const)('DV-17 in %s wraps too', (...[, mode, body]) => {
    view(body, mode);
    const block = closest(/^a{300}/, 'pre');
    expect(block.scrollWidth).toBeLessThanOrEqual(block.clientWidth);
  });
});

describe('the mark of a quote or an item', () => {
  it.each([
    ['a code block before Hebrew', '> ```\n> x = 1\n> ```\n>\n> שלום'],
    ['a Hebrew code block before Hebrew', '> ```\n> שלום\n> ```\n>\n> עולם'],
    ['a paragraph without letters', '> 2024\n>\n> שלום'],
    ['a picture', '> ![](x)\n>\n> שלום'],
    ['a rule', '> ***\n>\n> שלום'],
  ])(
    'DV-24 a quote that begins with %s has its bar on the right',
    (...[, body]) => {
      view(body);
      const quote = styleOf(must(document.querySelector('blockquote')));
      expect(quote.borderRightWidth).toBe('4px');
      expect(quote.borderLeftWidth).toBe('0px');
    },
  );

  it('DV-24 an item that begins with a code block has its bullet where its words begin', () => {
    view('- ```\n  x = 1\n  ```\n\n  שלום');
    expect(styleOf(must(document.querySelector('li'))).direction).toBe('rtl');
  });

  it.each([
    ['item', '- ![](x) שלום', 'li'],
    ['quote', '> ![](x) שלום', 'blockquote'],
    ['paragraph', '![](x) שלום', 'p'],
  ])(
    'DV-19 the label of a picture does not decide the direction of its %s',
    (...[, body, tag]) => {
      view(body);
      expect(styleOf(must(document.querySelector(tag))).direction).toBe('rtl');
    },
  );

  it.fails(
    'DV-24 a quote of Hebrew code alone has its bar on the right',
    () => {
      view('> ```\n> שלום\n> ```');
      const quote = styleOf(must(document.querySelector('blockquote')));
      expect(quote.borderRightWidth).toBe('4px');
    },
  );
});
