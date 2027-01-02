import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { expectNothingLoaded, watchLoading } from '../../test/fixtures/loading';
import { DocumentViewer, type DocumentViewerProps } from './document-viewer';

function view(body: string, extra: Partial<DocumentViewerProps> = {}) {
  return render(
    <DocumentViewer
      body={body}
      label="Test document"
      mode="markdown"
      headingLevel={1}
      state="ready"
      {...extra}
    />,
  );
}

beforeEach(watchLoading);

describe('modes', () => {
  it('DV-1 plain-text mode shows markup exactly as given', () => {
    view('<script>alert(1)</script>', { mode: 'text' });
    expectNothingLoaded();
    expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument();
  });

  it('DV-1 plain-text mode keeps every line of a multi-line body, markup included', () => {
    const { container } = view('first <b>line</b>\nsecond line', {
      mode: 'text',
    });
    expect(screen.getByText('first <b>line</b>')).toBeInTheDocument();
    expect(screen.getByText('second line')).toBeInTheDocument();
    expect(container.querySelector('b')).toBeNull();
  });

  it('DV-1 DV-6 Markdown mode renders the body as Markdown below the caller heading level', () => {
    view('# Title\n\n<b>bold</b>', { headingLevel: 3 });
    expect(screen.getByRole('heading', { name: 'Title' }).tagName).toBe('H4');
    expect(document.querySelector('b')).toBeNull();
  });

  it('DV-5 a focused link keeps focus when the viewer re-renders', () => {
    const viewer = () => (
      <DocumentViewer
        body="[Go](https://example.com/doc)"
        label="Doc"
        mode="markdown"
        headingLevel={1}
        state="ready"
      />
    );
    const { rerender } = render(viewer());
    const link = screen.getByRole('link', { name: 'Go' });
    link.focus();
    rerender(viewer());
    expect(link).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Go' })).toBe(link);
  });

  it('DV-19 each line of a plain text has its own direction', () => {
    view('one\nقلعة', { mode: 'text' });
    expect(screen.getByText('قلعة').parentElement).toHaveAttribute(
      'dir',
      'auto',
    );
  });
});

describe('fragments and states', () => {
  it('DV-10 a fragment says it is part of a longer document and that more follows', () => {
    view('Fragment body', {
      mode: 'text',
      range: { start: 100, end: 200, nextStart: 200 },
    });
    expect(
      screen.getByText(/longer document|not the full document/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/continues/i)).toBeInTheDocument();
  });

  it('DV-11 loading is announced politely and shows no text', () => {
    view('hidden body', { state: 'loading' });
    expect(screen.getByRole('status')).toHaveTextContent(/loading/i);
    expect(screen.queryByText('hidden body')).not.toBeInTheDocument();
  });

  it('DV-12 failure is an alert; empty and unavailable say so', () => {
    const { rerender } = view('', { state: 'error' });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(
      <DocumentViewer
        body=""
        label="Doc"
        mode="text"
        headingLevel={1}
        state="empty"
      />,
    );
    expect(screen.getByText(/no content/i)).toBeInTheDocument();
    rerender(
      <DocumentViewer
        body=""
        label="Doc"
        mode="text"
        headingLevel={1}
        state="unavailable"
        unavailableReason="Withheld"
      />,
    );
    expect(screen.getByText('Withheld')).toBeInTheDocument();
    expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
  });
});

describe('rendering', () => {
  it('DV-14 renders as server markup with its links', () => {
    const html = renderToStaticMarkup(
      <DocumentViewer
        body="[safe](https://example.com/doc)"
        label="Doc"
        mode="markdown"
        headingLevel={2}
        state="ready"
      />,
    );
    expect(html).toContain('<a href="https://example.com/doc"');
  });
});

const NOTICE = /shown as plain text/i;

/** The viewer as the server draws it. It is read as a string: a browser of a test is slow to parse it. */
function serverPage(body: string, mode: 'text' | 'markdown' = 'markdown') {
  return renderToStaticMarkup(
    <DocumentViewer
      body={body}
      label="Doc"
      mode={mode}
      headingLevel={1}
      state="ready"
    />,
  );
}

const lines = (count: number, ending = '\n') =>
  Array.from({ length: count }, () => 'a').join(ending);

/** A quote, a list, and emphasis, each `depth` deep, every line or mark with a word of its own. */
const quotes = (depth: number) => `${'>'.repeat(depth)} w0`;
const lists = (depth: number) =>
  Array.from(
    { length: depth },
    (_, level) => `${'  '.repeat(level)}- w${String(level)}`,
  ).join('\n');
const emphases = (depth: number) =>
  [
    ...Array.from({ length: depth }, (_, level) => `_w${String(level)}`),
    ...Array.from(
      { length: depth },
      (_, level) => `w${String(depth + level)}_`,
    ),
  ].join(' ');

/** The words of a body or of a page, each of the form `w7`. */
const words = (text: string) => text.match(/w\d+/g) ?? [];

// Each limit of DV-26: the largest body inside it and the smallest beyond it.
const LIMITS: readonly (readonly [
  name: string,
  inside: string,
  beyond: string,
])[] = [
  ['characters', 'a'.repeat(100_000), 'a'.repeat(100_001)],
  ['lines', lines(2000), lines(2001)],
  ['lines ended by a return', lines(2000, '\r'), lines(2001, '\r')],
  ['inline marks', 'a_a '.repeat(3000), `${'a_a '.repeat(3000)}!`],
  ['pictures', '![a](b) '.repeat(100), '![a](b) '.repeat(101)],
  ['list marks', '- - a\n'.repeat(1000), '- - a\n'.repeat(1000) + '- a'],
  ['quote marks', '> > a\n'.repeat(1000), '> > a\n'.repeat(1000) + '> a'],
  [
    'numbered marks',
    '1. 1. a\n'.repeat(1000),
    '1) 1) a\n'.repeat(1000) + '1) a',
  ],
  ['columns before the words', `${' '.repeat(100)}a`, `${' '.repeat(101)}a`],
  ['tabs before the words', `${'\t'.repeat(25)}a`, `${'\t'.repeat(26)}a`],
  [
    'columns after a byte order mark',
    `\u{feff}${' '.repeat(99)}a`,
    `\u{feff}${' '.repeat(101)}a`,
  ],
  ['depth of quotes', quotes(22), quotes(23)],
  ['depth of lists', lists(11), lists(12)],
  ['depth of emphasis', emphases(22), emphases(23)],
];

describe('a Markdown body too large or complex to format', () => {
  it.each(LIMITS)(
    'DV-25 DV-26 beyond the limit of %s it is plain text and says so',
    (...[, , beyond]) => {
      const page = serverPage(beyond);
      expect(page).toMatch(NOTICE);
      expect(page).not.toContain('document-viewer-markdown');
    },
  );

  it.each(LIMITS)(
    'DV-26 at the limit of %s it is still Markdown',
    (...[, inside]) => {
      const page = serverPage(inside);
      expect(page).not.toMatch(NOTICE);
      expect(page).toContain('document-viewer-markdown');
    },
  );

  it.each([
    ['quotes', quotes(22)],
    ['lists', lists(11)],
    ['emphasis', emphases(22)],
    ['all three', `> > > - - - - ${emphases(11)}`],
  ])(
    'DV-26 every word of the deepest Markdown of %s is drawn',
    (...[, body]) => {
      const page = serverPage(body);
      expect(page).toContain('document-viewer-markdown');
      expect(words(page)).toEqual(words(body));
    },
  );

  it.each([
    ['emphasis', emphases(400)],
    ['emphasis inside quotes', `${'>'.repeat(60)} ${emphases(400)}`],
    ['emphasis far deeper', emphases(600)],
  ])('DV-25 no word of very deep %s is lost', (...[, body]) => {
    const page = serverPage(body);
    expect(page).toMatch(NOTICE);
    expect(words(page)).toEqual(words(body));
  });

  it('DV-25 no character is lost, in the browser too', () => {
    const body = `# Title\n\n<b>${'>'.repeat(101)} [x](https://example.com/)`;
    view(`${'>'.repeat(101)}\n${body}`);
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByText('# Title')).toBeInTheDocument();
    expect(screen.getByText(/<b>>>>/)).toHaveTextContent(
      '[x](https://example.com/)',
    );
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('DV-25 an ordinary long document is Markdown', () => {
    const section =
      '## The tower\n\nShe climbed the *old* stairs, **slowly**, and read [the note](https://example.com/n) by the `lamp`.\n\n- a key\n- a map of the_lower_town\n\n> Wait for me.\n\n';
    const page = serverPage(section.repeat(100));
    expect(page.match(/<h3 /g)).toHaveLength(100);
    expect(page).not.toMatch(NOTICE);
  });

  it('DV-19 DV-20 a text of more than 2,000 lines is one block, each line in its own direction', () => {
    const page = serverPage(lines(2001), 'text');
    expect(page).toContain('<pre dir="auto"');
    expect(page).not.toContain('<span');
    const numbered = serverPage(lines(2000), 'text');
    expect(numbered).toMatch(/<span aria-hidden="true" [^>]*select-none/);
  });

  it('DV-25 plain-text mode says nothing of formatting', () => {
    view('a'.repeat(100_001), { mode: 'text' });
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });
});
