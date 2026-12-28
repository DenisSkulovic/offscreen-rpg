import { describe, expect, it } from 'vitest';
import { rehypeDirection, remarkHtmlAsText } from './markdown-tree';

interface Node {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}

const element = (tagName: string, ...children: Node[]) => ({
  type: 'element',
  tagName,
  properties: {} as Record<string, unknown>,
  children,
});
const text = (value: string) => ({ type: 'text', value });

describe('raw HTML', () => {
  it('DV-18 inline HTML becomes text, and a block of it a block of text', () => {
    const tree = {
      type: 'root',
      children: [
        { type: 'paragraph', children: [{ type: 'html', value: '<i>' }] },
        { type: 'html', value: '<div>\nx' },
      ],
    };

    remarkHtmlAsText()(tree);

    expect(tree.children).toEqual([
      { type: 'paragraph', children: [text('<i>')] },
      {
        type: 'paragraph',
        data: { hName: 'div' },
        children: [text('<div>\nx')],
      },
    ]);
  });
});

describe('direction', () => {
  it('DV-19 each block takes its own direction, and a quote that of its first text', () => {
    const first = element('p', text('a'));
    const second = element('p', text('b'));
    const quote = element('blockquote', text('\n'), first, second);

    rehypeDirection()(element('root', quote));

    expect(quote.properties).toEqual({ dir: 'auto' });
    expect(first.properties).toEqual({});
    expect(second.properties).toEqual({ dir: 'auto' });
  });

  it('DV-19 a list takes no direction, and an item with its own text keeps it from the list inside', () => {
    const inner = element('li', text('b'));
    const list = element('ul', inner);
    const item = element('li', text('a'), list);

    rehypeDirection()(element('root', element('ul', item)));

    expect(list.properties).toEqual({});
    expect(item.properties).toEqual({ dir: 'auto' });
    expect(inner.properties).toEqual({ dir: 'auto' });
  });

  it('DV-19 a code block is cut into lines that lose no character', () => {
    const code = element('code', text('a\n\nb\n'));

    rehypeDirection()(element('root', element('pre', code)));

    expect(code.children).toEqual(
      ['a\n', '\n', 'b\n'].map((line) => ({
        ...element('span', text(line)),
        properties: { dir: 'auto' },
      })),
    );
  });
});
