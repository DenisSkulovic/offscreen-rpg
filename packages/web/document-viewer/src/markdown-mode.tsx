import {
  type ComponentPropsWithoutRef,
  createElement,
  type ReactNode,
} from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeSlug from 'rehype-slug';
import { Preformatted } from './preformatted';

/** Heading identifiers derived from a document carry this prefix, so they never collide with the host page (GitHub's convention). */
const ID_PREFIX = 'user-content-';

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

/** An absolute `https:` URL or an in-document fragment; anything else is not a link. */
function safeHref(url: string | undefined): string | undefined {
  const trimmed = url?.trim() ?? '';
  if (trimmed.startsWith('#')) {
    return trimmed.length > 1 ? `#${ID_PREFIX}${trimmed.slice(1)}` : undefined;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

function Link({
  href,
  children,
}: {
  href?: string | undefined;
  children?: ReactNode;
}) {
  const target = safeHref(href);
  if (target === undefined) {
    return <span>{children}</span>;
  }
  const external = !target.startsWith('#');
  return (
    <a
      href={target}
      className="text-primary underline underline-offset-4"
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {children}
    </a>
  );
}

/** The alternative text, or else the address the image would have come from. */
function imageLabel(alt: string | undefined, src: unknown): string {
  const text = alt?.trim() ?? '';
  if (text !== '') {
    return text;
  }
  return typeof src === 'string' ? src.trim() : '';
}

function ImageAsText({
  alt,
  src,
}: {
  alt?: string | undefined;
  src?: unknown;
}) {
  const label = imageLabel(alt, src);
  return <span>{label ? `[image: ${label}]` : '[image]'}</span>;
}

const HEADING_TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;

const HEADING_CLASS = [
  '',
  'text-2xl',
  'text-xl',
  'text-lg',
  'text-base',
  'text-base',
  'text-base',
];

/** Renders Markdown heading `depth` one level per depth below the caller's `level`, capped at h6. */
function headingAt(level: HeadingLevel, depth: number) {
  const rank = Math.min(level + depth, 6);
  const tag = HEADING_TAGS[rank - 1] ?? 'h6';
  return function Heading({ id, children }: ComponentPropsWithoutRef<'h1'>) {
    return createElement(
      tag,
      { id, className: `${HEADING_CLASS[rank] ?? ''} font-semibold` },
      children,
    );
  };
}

function componentsFor(level: HeadingLevel): Components {
  return {
    a: ({ href, children }) => <Link href={href}>{children}</Link>,
    img: ({ alt, src }) => <ImageAsText alt={alt} src={src} />,
    h1: headingAt(level, 1),
    h2: headingAt(level, 2),
    h3: headingAt(level, 3),
    h4: headingAt(level, 4),
    h5: headingAt(level, 5),
    h6: headingAt(level, 6),
    pre: ({ children }) => <Preformatted>{children}</Preformatted>,
  };
}

/** Markdown without raw HTML, remote images or unsafe links. */
export function MarkdownBody({
  body,
  headingLevel,
}: Readonly<{ body: string; headingLevel: HeadingLevel }>) {
  return (
    <ReactMarkdown
      skipHtml
      rehypePlugins={[[rehypeSlug, { prefix: ID_PREFIX }]]}
      components={componentsFor(headingLevel)}
    >
      {body}
    </ReactMarkdown>
  );
}
