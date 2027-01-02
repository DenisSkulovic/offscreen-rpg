import { exceedsMarkdownLimits, MAX_LINES } from '../markdown-limits';
import { type HeadingLevel, MarkdownBody } from './markdown-mode';
import { Preformatted } from './preformatted';

interface DocumentViewerRange {
  start: number;
  end: number;
  nextStart?: number;
}

export interface DocumentViewerProps {
  body: string;
  range?: DocumentViewerRange;
  label: string;
  mode: 'text' | 'markdown';
  /** The heading level of the section that holds the viewer; document headings start one below it. */
  headingLevel: HeadingLevel;
  state: 'ready' | 'loading' | 'error' | 'empty' | 'unavailable';
  unavailableReason?: string;
}

function RangeStartMarker({ range }: { range: DocumentViewerRange }) {
  return (
    <p
      data-testid="range-start-marker"
      className="text-sm text-muted-foreground"
    >
      Document fragment (characters {range.start}–{range.end}); not the full
      document.
    </p>
  );
}

function RangeContinueMarker({ nextStart }: { nextStart: number }) {
  return (
    <p
      data-testid="range-continue-marker"
      className="text-sm text-muted-foreground"
    >
      Continues at character {nextStart}.
    </p>
  );
}

function TextBody({ body }: { body: string }) {
  const lines = body.split('\n');
  // One block is one text however many lines it has, and a browser still gives each of its lines a
  // direction of its own (DV-19, DV-20).
  if (lines.length <= 1 || lines.length > MAX_LINES) {
    return <Preformatted dir="auto">{body}</Preformatted>;
  }

  return (
    <Preformatted>
      {lines.map((line, index) => (
        // eslint-disable-next-line @eslint-react/no-array-index-key -- a read-only body never reorders; a line's number is its identity.
        <TextLine key={index} lineNumber={index + 1} text={line} />
      ))}
    </Preformatted>
  );
}

function TextLine({ lineNumber, text }: { lineNumber: number; text: string }) {
  return (
    // A wrapped line goes on under its words, not under its number.
    <span dir="auto" className="block ps-11 -indent-11">
      <span
        aria-hidden
        className="me-3 inline-block w-8 text-end indent-0 text-muted-foreground select-none"
      >
        {lineNumber}
      </span>
      <span>{text}</span>
      {'\n'}
    </span>
  );
}

/** The body as Markdown, or, beyond the limits, as the text it is (DV-25). */
function FormattedBody({
  body,
  headingLevel,
}: {
  body: string;
  headingLevel: HeadingLevel;
}) {
  if (exceedsMarkdownLimits(body)) {
    return (
      <>
        <p className="text-sm text-muted-foreground">
          Shown as plain text: this document is too large or complex to format.
        </p>
        <TextBody body={body} />
      </>
    );
  }
  return (
    <div data-testid="document-viewer-markdown" className="space-y-4">
      <MarkdownBody body={body} headingLevel={headingLevel} />
    </div>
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
          {unavailableReason?.trim()
            ? unavailableReason.trim()
            : 'This document is not available to display.'}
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
  headingLevel,
  state,
  unavailableReason,
}: DocumentViewerProps) {
  const isReady = state === 'ready';

  return (
    <section
      aria-label={label}
      aria-busy={state === 'loading'}
      className="min-w-0 space-y-4 wrap-anywhere text-foreground"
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
            <FormattedBody body={body} headingLevel={headingLevel} />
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
