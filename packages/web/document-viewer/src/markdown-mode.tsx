import type { Components } from 'react-markdown';
import ReactMarkdown from 'react-markdown';
import { useCallback, useMemo, useState } from 'react';

/** Allows only https: URLs and in-page #fragment links after sanitization. */
export function sanitizeMarkdownUrl(url: string): string {
  const trimmed = url.trim();
  if (trimmed.startsWith('#')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    /* reject relative and malformed URLs */
  }
  return '';
}

function resolveSafeHref(href: string | undefined): string | undefined {
  if (href === undefined) {
    return undefined;
  }
  const sanitized = sanitizeMarkdownUrl(href);
  return sanitized.length > 0 ? sanitized : undefined;
}

type InertSafeLinkProps = {
  href?: string;
  children?: React.ReactNode;
};

function InertSafeLink({ href, children }: InertSafeLinkProps) {
  const safeHref = resolveSafeHref(href);
  const [activated, setActivated] = useState(false);

  const activate = useCallback(() => {
    if (!safeHref) {
      return;
    }
    if (safeHref.startsWith('#')) {
      window.location.hash = safeHref;
      return;
    }
    setActivated(true);
    window.open(safeHref, '_blank', 'noopener,noreferrer');
  }, [safeHref]);

  if (!safeHref) {
    return <span>{children}</span>;
  }

  if (activated) {
    return (
      <a href={safeHref} rel="noreferrer noopener" target="_blank">
        {children}
      </a>
    );
  }

  return (
    <span
      role="link"
      tabIndex={0}
      onClick={(event) => {
        event.preventDefault();
        activate();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          activate();
        }
      }}
    >
      {children}
    </span>
  );
}

type ImageAsTextProps = {
  alt?: string;
  src?: string;
};

function ImageAsText({ alt, src }: ImageAsTextProps) {
  const label = alt?.trim() || src?.trim() || '';
  return <span>{label ? `[image: ${label}]` : '[image]'}</span>;
}

const markdownComponents: Components = {
  a: ({ href, children }) => (
    <InertSafeLink
      {...(href !== undefined ? { href } : {})}
    >
      {children}
    </InertSafeLink>
  ),
  img: ({ alt, src }) => (
    <ImageAsText
      {...(alt !== undefined ? { alt } : {})}
      {...(typeof src === 'string' ? { src } : {})}
    />
  ),
};

export type MarkdownBodyProps = {
  body: string;
};

export function MarkdownBody({ body }: MarkdownBodyProps) {
  const urlTransform = useMemo(
    () => (url: string) => sanitizeMarkdownUrl(url),
    [],
  );

  return (
    <ReactMarkdown
      skipHtml
      urlTransform={urlTransform}
      components={markdownComponents}
    >
      {body}
    </ReactMarkdown>
  );
}