import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { expectNothingLoaded, watchLoading } from '../../test/fixtures/loading';
import { type HeadingLevel, MarkdownBody } from './markdown-mode';

function view(body: string, headingLevel: HeadingLevel = 1) {
  return render(<MarkdownBody body={body} headingLevel={headingLevel} />);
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

describe('reading', () => {
  it.fails('DV-18 words that look like raw HTML are shown as text', () => {
    view('The door to <The Tower> opens.');
    expect(
      screen.getByText('The door to <The Tower> opens.'),
    ).toBeInTheDocument();
  });

  it.fails.each([
    ['paragraph', 'قلعة'],
    ['heading', '# قلعة'],
    ['list item', '- قلعة'],
  ])('DV-19 a %s has its own direction', (...[, body]) => {
    view(body);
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
      <MarkdownBody body="[safe](https://example.com/doc)" headingLevel={1} />,
    );
    expect(screen.getByRole('link', { name: 'safe' })).toBe(link);
    expect(link).toHaveFocus();
  });

  it('DV-17 a code block scrolls in its own keyboard-reachable region', () => {
    view('```\nconst a = 1;\n```');
    expect(screen.getByText('const a = 1;').closest('pre')).toHaveAttribute(
      'tabindex',
      '0',
    );
  });
});
