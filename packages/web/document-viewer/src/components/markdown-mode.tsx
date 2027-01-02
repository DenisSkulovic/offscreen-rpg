import {
  createElement,
  type JSX,
  type ReactElement,
  type ReactNode,
} from 'react';
import ReactMarkdown, {
  type Components,
  type ExtraProps,
  type Options,
} from 'react-markdown';
import { slug } from 'github-slugger';
import rehypeSlug from 'rehype-slug';
import {
  rehypeDirection,
  remarkDepthLimit,
  remarkHtmlAsText,
  TooDeep,
} from '../markdown-tree';
import { Preformatted } from './preformatted';

/** Heading identifiers derived from a document carry this prefix, so they never collide with the host page (GitHub's convention). */
const ID_PREFIX = 'user-content-';

const LINK_CLASS = 'text-primary underline underline-offset-4';

/** The caller's own heading level; the document's headings start one below it, so at most 5. */
export type HeadingLevel = 1 | 2 | 3 | 4 | 5;

/** An absolute `https:` URL or an in-document fragment; anything else is not a link. */
function safeHref(url: string | undefined): string | undefined {
  const trimmed = url?.trim() ?? '';
  if (trimmed.startsWith('#')) {
    return trimmed.length > 1
      ? `#${ID_PREFIX}${slug(decoded(trimmed.slice(1)))}`
      : undefined;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

/** A fragment as written, percent-decoding it when it is valid. */
function decoded(fragment: string): string {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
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
  if (target.startsWith('#')) {
    return (
      <a href={target} className={LINK_CLASS}>
        {children}
      </a>
    );
  }
  return (
    <>
      <a
        href={target}
        className={LINK_CLASS}
        target="_blank"
        rel="noopener noreferrer"
      >
        {children}
      </a>{' '}
      {/* Its words may claim another place. A direction of its own keeps it out of the paragraph's choice (DV-19). */}
      <span dir="ltr" className="text-muted-foreground">
        ({new URL(target).host})
      </span>
    </>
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
  // A direction of its own keeps the English label out of the choice its paragraph makes (DV-19).
  return <span dir="auto">{label ? `[image: ${label}]` : '[image]'}</span>;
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
  return styled(tag, `${HEADING_CLASS[rank] ?? ''} font-semibold`);
}

/** `tag` with the look of its part; it keeps what the tree gave it, such as `id`, `dir` or `start`. */
function styled<Tag extends keyof JSX.IntrinsicElements>(
  tag: Tag,
  className: string,
) {
  return function Part({
    node: _node,
    ...props
  }: JSX.IntrinsicElements[Tag] & ExtraProps) {
    return createElement<object>(tag, { ...props, className });
  };
}

// Preflight takes away what tells the parts of a text apart (DV-22, DV-23). The sides are logical,
// so that a bar, a bullet or a number stands where its text begins (DV-24).
const PARTS: Components = {
  // Also inside a list item, whose own spacing is narrower.
  p: styled('p', 'not-first:mt-4'),
  // Only a block of raw HTML arrives as a `div`; its lines are kept (DV-18).
  div: styled('div', 'whitespace-pre-wrap'),
  ul: styled('ul', 'list-disc space-y-1'),
  ol: styled('ol', 'list-decimal space-y-1'),
  li: styled('li', 'ms-8 space-y-1'),
  blockquote: styled(
    'blockquote',
    'space-y-4 border-s-4 border-muted-foreground ps-4',
  ),
  code: styled('code', 'rounded-sm bg-muted px-1 font-mono'),
  // A line of a code block has its own direction only as a block.
  span: styled('span', 'block'),
  hr: styled('hr', 'border-border'),
};

function componentsFor(level: HeadingLevel): Components {
  return {
    ...PARTS,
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

/**
 * Built once per level: react-markdown uses these as element types, so a new map on each render
 * would remount every link and heading and lose a reader's focus.
 */
const COMPONENTS: Record<HeadingLevel, Components> = {
  1: componentsFor(1),
  2: componentsFor(2),
  3: componentsFor(3),
  4: componentsFor(4),
  5: componentsFor(5),
};

const REMARK_PLUGINS: NonNullable<Options['remarkPlugins']> = [
  remarkDepthLimit,
  remarkHtmlAsText,
];
const REHYPE_PLUGINS: NonNullable<Options['rehypePlugins']> = [
  [rehypeSlug, { prefix: ID_PREFIX }],
  rehypeDirection,
];

/**
 * Markdown with raw HTML as text, without remote images or unsafe links; `otherwise` where it nests
 * too deep to be drawn (DV-25).
 */
export function MarkdownBody({
  body,
  headingLevel,
  otherwise,
}: {
  body: string;
  headingLevel: HeadingLevel;
  otherwise?: ReactNode;
}) {
  const drawn = read(body, headingLevel);
  if (drawn === undefined) {
    return otherwise;
  }
  return (
    <div data-testid="document-viewer-markdown" className="space-y-4">
      {drawn}
    </div>
  );
}

/** Nothing for a body that nests too deep. */
function read(
  body: string,
  headingLevel: HeadingLevel,
): ReactElement | undefined {
  try {
    // Called, not drawn as an element: it reads the body here, where its refusal can be caught.
    return ReactMarkdown({
      remarkPlugins: REMARK_PLUGINS,
      rehypePlugins: REHYPE_PLUGINS,
      components: COMPONENTS[headingLevel],
      children: body,
    });
  } catch (error) {
    if (error instanceof TooDeep) {
      return undefined;
    }
    throw error;
  }
}
