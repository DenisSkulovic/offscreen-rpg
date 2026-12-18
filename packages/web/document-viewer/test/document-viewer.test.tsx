import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentViewer, type DocumentViewerProps } from '../src/index';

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

function expectNothingLoaded() {
  expect(document.querySelector('script, img, iframe')).toBeNull();
  expect(globalThis.fetch).not.toHaveBeenCalled();
  if (typeof globalThis.Image !== 'undefined') {
    expect(globalThis.Image).not.toHaveBeenCalled();
  }
}

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(''));
  if (typeof globalThis.Image !== 'undefined') {
    vi.spyOn(globalThis, 'Image').mockImplementation(function MockImage() {
      return document.createElement('img');
    });
  }
});

describe('untrusted content', () => {
  it('DV-1 raw HTML in Markdown never becomes markup', () => {
    view(
      '<script>alert("x")</script>\n\n<b onclick="x()">bold</b>\n\nSafe line',
    );
    expectNothingLoaded();
    expect(document.querySelector('b')).toBeNull();
    expect(screen.getByText(/Safe line/)).toBeInTheDocument();
  });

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
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('reading', () => {
  it('DV-4 DV-5 an https link is a native link with no referrer or opener', () => {
    view('[safe](https://example.com/doc)');
    const link = screen.getByRole('link', { name: 'safe' });
    expect(link.tagName).toBe('A');
    expect(link).toHaveAttribute('href', 'https://example.com/doc');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toMatch(/noopener/);
    expect(link.getAttribute('rel')).toMatch(/noreferrer/);
    expectNothingLoaded();
  });

  it('DV-6 document headings start below the caller heading level', () => {
    view('# Title\n\n## Part', { headingLevel: 2 });
    expect(screen.getByRole('heading', { name: 'Title' }).tagName).toBe('H3');
    expect(screen.getByRole('heading', { name: 'Part' }).tagName).toBe('H4');
  });

  it('DV-7 a fragment link reaches its heading through a prefixed identifier', () => {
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
    expect(
      screen.getByRole('link', { name: 'Bad' }).getAttribute('href'),
    ).toMatch(/^#/);
  });

  it('DV-5 a focused link keeps focus when the viewer re-renders', () => {
    const { rerender } = view('[safe](https://example.com/doc)');
    const link = screen.getByRole('link', { name: 'safe' });
    link.focus();
    rerender(
      <DocumentViewer
        body="[safe](https://example.com/doc)"
        label="Test document"
        mode="markdown"
        headingLevel={1}
        state="ready"
      />,
    );
    expect(screen.getByRole('link', { name: 'safe' })).toBe(link);
    expect(document.activeElement).toBe(link);
  });

  it.todo('DV-8 prose reflows at 320 px and 200 % text (browser suite)');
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
    expect(screen.queryByText('hidden body')).toBeNull();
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
    expect(screen.queryByText(/loading/i)).toBeNull();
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
