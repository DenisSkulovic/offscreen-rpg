import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { expectNothingLoaded, watchLoading } from '../../test/fixtures/loading';
import { type HeadingLevel, MarkdownBody } from './markdown-mode';

function view(body: string, headingLevel: HeadingLevel = 1) {
  return render(
    <MarkdownBody body={body} headingLevel={headingLevel} otherwise={null} />,
  );
}

beforeEach(watchLoading);

describe('untrusted content', () => {
  it('DV-1 raw HTML in Markdown never becomes markup', () => {
    view(
      '<script>alert("x")</script>\n\n<b onclick="x()">bold</b>\n\nSafe line',
    );
    expectNothingLoaded();
    expect(document.querySelector('b')).toBeNull();
    expect(screen.getByText(/Safe line/)).toBeInTheDocument();
  });

  it('DV-2 an image is shown as its alternative text and never loaded', () => {
    view('![tracker](https://evil.example/track.gif)');
    expectNothingLoaded();
    expect(screen.getByText(/tracker/)).toBeInTheDocument();
  });

  it.each([
    ['javascript:', '[probe](javascript:alert(1))', 'probe'],
    ['relative', '[up](../secret/doc)', 'up'],
    [
      'http',
      '[metadata](http://169.254.169.254/latest/meta-data/)',
      'metadata',
    ],
    ['file', '[file](file:///etc/passwd)', 'file'],
  ])('DV-3 a %s target renders as plain text', (...[, body, text]) => {
    view(body);
    expectNothingLoaded();
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

// Hostile Markdown, each with a piece of it that must be readable on the page.
const HOSTILE: readonly (readonly [
  name: string,
  body: string,
  shown: string,
])[] = [
  ['a script', '<script>alert(1)</script>', '<script>alert(1)</script>'],
  [
    'an image with a handler',
    '<img src="https://evil.example/x" onerror="alert(1)">',
    'onerror="alert(1)"',
  ],
  [
    'a frame',
    '<iframe src="https://evil.example/"></iframe>',
    '<iframe src="https://evil.example/">',
  ],
  ['a drawing', '<svg onload="alert(1)"><use href="#x"/></svg>', '<svg'],
  [
    'a style attribute',
    'A <b style="position:fixed">bold</b> word',
    '<b style="position:fixed">',
  ],
  [
    'a script address',
    '<a href="javascript:alert(1)">open</a>',
    'href="javascript:alert(1)"',
  ],
  ['an unclosed tag', '<div onclick="x()"\nstill open', '<div onclick="x()"'],
  [
    'markup inside a link text',
    '[<img src=x onerror=alert(1)>](https://example.com/)',
    '<img src=x onerror=alert(1)>',
  ],
  ['a comment', '<!-- <script>alert(1)</script> -->', '<!--'],
  ['markup in a list', '- <script>alert(1)</script>', '<script>'],
  [
    'markup in a line like a table row',
    '| <script>alert(1)</script> | x |',
    '<script>',
  ],
];

/** Elements and attributes that only the raw HTML above asks for. */
const FORBIDDEN =
  'script, img, iframe, svg, use, b, [onerror], [onload], [onclick], [style], [src], a[href^="javascript"]';

describe('hostile raw HTML', () => {
  it.each(HOSTILE)(
    'DV-1 DV-18 %s is shown as text and becomes nothing else',
    (...[, body, shown]) => {
      const { container } = view(body);
      expect(container.textContent).toContain(shown);
      expect(container.querySelector(FORBIDDEN)).toBeNull();
      expectNothingLoaded();
    },
  );

  it.each(HOSTILE)(
    'DV-1 DV-18 %s is text in the server HTML too',
    (...[, body, shown]) => {
      const page = document.createElement('template');
      page.innerHTML = renderToStaticMarkup(
        <MarkdownBody body={body} headingLevel={1} otherwise={null} />,
      );
      expect(page.content.textContent).toContain(shown);
      expect(page.content.querySelector(FORBIDDEN)).toBeNull();
    },
  );
});

describe('reading', () => {
  it.each([
    'The door to <The Tower> opens.',
    '<The Tower> stands alone.',
    '<The Tower>',
    'She wrote <!-- not yet --> and left.',
  ])('DV-18 words that look like raw HTML are shown as text: %s', (body) => {
    view(body);
    expect(screen.getByText(body)).toBeInTheDocument();
  });

  it.each([
    ['paragraph', 'قلعة'],
    ['heading', '# قلعة'],
    ['list item', '- قلعة'],
  ])('DV-19 a %s has its own direction', (...[, body]) => {
    view(body);
    expect(screen.getByText('قلعة')).toHaveAttribute('dir', 'auto');
  });

  it('DV-19 each line of a code block has its own direction', () => {
    view('```\nfirst\nقلعة\n```');
    expect(screen.getByText('first')).toHaveAttribute('dir', 'auto');
    expect(screen.getByText('قلعة')).toHaveAttribute('dir', 'auto');
  });

  it('DV-4 DV-5 an https link is a native link with no referrer or opener', () => {
    view('[safe](https://example.com/doc)');
    const link = screen.getByRole('link', { name: 'safe' });
    expect(link.tagName).toBe('A');
    expect(link).toHaveAttribute('href', 'https://example.com/doc');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringMatching(/noopener/));
    expect(link).toHaveAttribute('rel', expect.stringMatching(/noreferrer/));
    expectNothingLoaded();
  });

  it.each([
    ['https://example.com/doc?q=1', 'example.com'],
    ['https://bank.example@evil.example:8443/', 'evil.example:8443'],
    ['https://exаmple.com/', 'xn--exmple-4nf.com'],
  ])(
    'DV-27 an external link is followed by the host it leads to: %s',
    (...[address, host]) => {
      const { container } = view(`[https://bank.example](${address})`);
      expect(container.textContent).toContain(`https://bank.example (${host})`);
      expect(screen.getByRole('link').textContent).toBe('https://bank.example');
    },
  );

  it('DV-27 a link within the document and a refused link show no host', () => {
    const { container } = view('[Go](#part) and [up](../x)\n\n## Part');
    expect(container.textContent).not.toContain('(');
  });

  it('DV-6 document headings start below the caller heading level', () => {
    view('# Title\n\n## Part', 2);
    expect(screen.getByRole('heading', { name: 'Title' }).tagName).toBe('H3');
    expect(screen.getByRole('heading', { name: 'Part' }).tagName).toBe('H4');
  });

  it('DV-7 DV-16 a fragment link reaches its heading through a prefixed identifier', () => {
    view('[Go](#part)\n\n## Part');
    const heading = screen.getByRole('heading', { name: 'Part' });
    expect(heading.id).not.toBe('part');
    expect(heading.id).toMatch(/part$/);
    expect(screen.getByRole('link', { name: 'Go' })).toHaveAttribute(
      'href',
      `#${heading.id}`,
    );
  });

  it('DV-7 a fragment written with other casing reaches its heading', () => {
    view('[Go](#Part)\n\n## Part');
    const heading = screen.getByRole('heading', { name: 'Part' });
    expect(screen.getByRole('link', { name: 'Go' })).toHaveAttribute(
      'href',
      `#${heading.id}`,
    );
  });

  it('DV-7 a percent-encoded fragment reaches its heading, and a malformed one stays a link', () => {
    view('[Go](#caf%C3%A9)\n\n## café\n\n[Bad](#100%)');
    const heading = screen.getByRole('heading', { name: 'café' });
    expect(screen.getByRole('link', { name: 'Go' })).toHaveAttribute(
      'href',
      `#${heading.id}`,
    );
    expect(screen.getByRole('link', { name: 'Bad' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^#/),
    );
  });

  it('DV-5 a focused link keeps focus when the body re-renders', () => {
    const { rerender } = view('[safe](https://example.com/doc)');
    const link = screen.getByRole('link', { name: 'safe' });
    link.focus();
    rerender(
      <MarkdownBody
        body="[safe](https://example.com/doc)"
        headingLevel={1}
        otherwise={null}
      />,
    );
    expect(screen.getByRole('link', { name: 'safe' })).toBe(link);
    expect(link).toHaveFocus();
  });

  it('DV-7 a heading with words that look like HTML is reached by them', () => {
    view('[Go](#the-tower)\n\n## The <Tower>');
    const heading = screen.getByRole('heading', { name: 'The <Tower>' });
    expect(screen.getByRole('link', { name: 'Go' })).toHaveAttribute(
      'href',
      `#${heading.id}`,
    );
  });
});
