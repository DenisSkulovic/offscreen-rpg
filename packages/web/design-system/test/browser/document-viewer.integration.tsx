import '../../.storybook/workshop.css';
import { cleanup, render, screen } from '@testing-library/react';
import { DocumentViewer } from '@offscreen/document-viewer';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DIRECTIONS, PARTS } from '../fixtures/documents';
import { must } from '../must';

afterEach(cleanup);

const view = (body: string) =>
  render(
    <div style={{ width: 384 }}>
      <DocumentViewer
        body={body}
        label="Document"
        mode="markdown"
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
