import { MarkdownBody } from './markdown-mode';

export type DocumentViewerRange = {
  start: number;
  end: number;
  nextStart?: number;
};

export type DocumentViewerProps = {
  body: string;
  range?: DocumentViewerRange;
  label: string;
  mode: 'text' | 'markdown';
  state: 'ready' | 'loading' | 'error' | 'empty' | 'unavailable';
  unavailableReason?: string;
};

function RangeStartMarker({ range }: { range: DocumentViewerRange }) {
  return (
    <p data-testid="range-start-marker">
      Document fragment (characters {range.start}–{range.end}); not the full
      document.
    </p>
  );
}

function RangeContinueMarker({ nextStart }: { nextStart: number }) {
  return (
    <p data-testid="range-continue-marker">
      Continues at character {nextStart}.
    </p>
  );
}

function TextBody({ body }: { body: string }) {
  const lines = body.split('\n');
  if (lines.length <= 1) {
    return <pre className="document-viewer-text">{body}</pre>;
  }

  return (
    <pre className="document-viewer-text">
      {lines.map((line, index) => (
        <TextLine key={index} lineNumber={index + 1} text={line} />
      ))}
    </pre>
  );
}

function TextLine({
  lineNumber,
  text,
}: {
  lineNumber: number;
  text: string;
}) {
  return (
    <span className="document-viewer-line">
      <span aria-hidden className="document-viewer-line-number">
        {lineNumber}
      </span>
      <span>{text}</span>
      {'\n'}
    </span>
  );
}

function StateMessage({
  state,
  unavailableReason,
}: {
  state: Exclude<DocumentViewerProps['state'], 'ready'>;
  unavailableReason?: string;
}) {
  switch (state) {
    case 'loading':
      return <p role="status">Loading document…</p>;
    case 'error':
      return <p role="alert">Could not display this document.</p>;
    case 'empty':
      return <p>No content to display.</p>;
    case 'unavailable':
      return (
        <p role="status">
          {unavailableReason?.trim() ||
            'This document is not available to display.'}
        </p>
      );
    default:
      return null;
  }
}

export function DocumentViewer({
  body,
  range,
  label,
  mode,
  state,
  unavailableReason,
}: DocumentViewerProps) {
  const isReady = state === 'ready';

  return (
    <section
      aria-label={label}
      aria-busy={state === 'loading'}
      className="document-viewer"
      data-testid="document-viewer"
    >
      {!isReady ? (
        <StateMessage
          state={state}
          {...(unavailableReason !== undefined ? { unavailableReason } : {})}
        />
      ) : (
        <>
          {range ? <RangeStartMarker range={range} /> : null}
          {mode === 'markdown' ? (
            <div data-testid="document-viewer-markdown">
              <MarkdownBody body={body} />
            </div>
          ) : (
            <TextBody body={body} />
          )}
          {range?.nextStart !== undefined ? (
            <RangeContinueMarker nextStart={range.nextStart} />
          ) : null}
        </>
      )}
    </section>
  );
}