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
