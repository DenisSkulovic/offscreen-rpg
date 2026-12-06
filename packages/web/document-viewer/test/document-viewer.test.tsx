import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentViewer } from '../src/document-viewer';

describe('DocumentViewer', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(''));
    if (typeof globalThis.Image !== 'undefined') {
      vi.spyOn(globalThis, 'Image').mockImplementation(function MockImage() {
        return {} as HTMLImageElement;
      });
    }
  });

  function renderMarkdown(body: string) {
    return render(
      <DocumentViewer
        body={body}
        label="Test document"
        mode="markdown"
        state="ready"
      />,
    );
  }

  function assertInertMarkdownSecurity() {
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('img')).toBeNull();
    expect(globalThis.fetch).not.toHaveBeenCalled();
    if (typeof globalThis.Image !== 'undefined') {
      expect(globalThis.Image).not.toHaveBeenCalled();
    }
  }

  it('P-08: raw script markdown renders inert with no network activity', () => {
    renderMarkdown('<script>alert("x")</script>\n\nSafe line');
    assertInertMarkdownSecurity();
    expect(screen.getByText(/Safe line/)).toBeInTheDocument();
  });

  it('P-08: javascript: links render inert with no network activity', () => {
    renderMarkdown('[probe](javascript:alert(1))');
    assertInertMarkdownSecurity();
    expect(screen.getByText('probe')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /probe/i })).toBeNull();
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
  });

  it('P-08: tracking images become text with no network activity', () => {
    renderMarkdown('![tracker](https://evil.example/track.gif)');
    assertInertMarkdownSecurity();
    expect(screen.getByText(/\[image: tracker\]/)).toBeInTheDocument();
  });

  it('P-08: relative traversal links render inert with no network activity', () => {
    renderMarkdown('[up](../secret/doc)');
    assertInertMarkdownSecurity();
    expect(screen.getByText('up')).toBeInTheDocument();
    expect(document.querySelector('a')).toBeNull();
  });

  it('P-08: private-link probe renders inert with no network activity', () => {
    renderMarkdown(
      '[metadata](http://169.254.169.254/latest/meta-data/)\n\n[file](file:///etc/passwd)',
    );
    assertInertMarkdownSecurity();
    expect(screen.getByText('metadata')).toBeInTheDocument();
    expect(screen.getByText('file')).toBeInTheDocument();
    expect(document.querySelector('a')).toBeNull();
  });

  it('shows explicit range continuation markers for fragments', () => {
    render(
      <DocumentViewer
        body="Fragment body"
        label="Ranged doc"
        mode="text"
        range={{ start: 100, end: 200, nextStart: 200 }}
        state="ready"
      />,
    );
    expect(screen.getByTestId('range-start-marker')).toHaveTextContent(
      /fragment/i,
    );
    expect(screen.getByTestId('range-start-marker')).toHaveTextContent(
      '100–200',
    );
    expect(screen.getByTestId('range-continue-marker')).toHaveTextContent(
      'Continues at character 200',
    );
  });

  it('activates safe https links from keyboard without prefetching', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    const user = userEvent.setup();
    renderMarkdown('[safe](https://example.com/doc)');
    assertInertMarkdownSecurity();

    const link = screen.getByRole('link', { name: /safe/i });
    link.focus();
    expect(link).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(openSpy).toHaveBeenCalledWith(
      'https://example.com/doc',
      '_blank',
      'noopener,noreferrer',
    );
    expect(globalThis.fetch).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });

  it('escapes raw markup in text mode', () => {
    render(
      <DocumentViewer
        body={'<script>alert(1)</script>'}
        label="Plain text"
        mode="text"
        state="ready"
      />,
    );
    assertInertMarkdownSecurity();
    expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument();
  });

  it('announces non-ready states accessibly', () => {
    const { rerender } = render(
      <DocumentViewer
        body=""
        label="Doc"
        mode="text"
        state="loading"
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(/loading/i);

    rerender(
      <DocumentViewer
        body=""
        label="Doc"
        mode="text"
        state="error"
      />,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();

    rerender(
      <DocumentViewer
        body=""
        label="Doc"
        mode="text"
        state="unavailable"
        unavailableReason="Withheld"
      />,
    );
    expect(screen.getByText('Withheld')).toBeInTheDocument();
  });
});