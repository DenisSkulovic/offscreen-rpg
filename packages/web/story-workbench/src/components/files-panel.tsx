import type {
  InfiniteData,
  UseInfiniteQueryResult,
} from '@tanstack/react-query';
import type {
  InspectionSteps,
  PublishedChangesPage,
} from '@offscreen/story-play/renewal/schemas';
import { Badge } from '@offscreen/design-system';
import { ReadFailed } from './read-state';
import { type Attempt, attemptsOf } from './steps-panel';

type Workspace = InspectionSteps[number]['workspace'][number];
export type Changes = UseInfiniteQueryResult<
  InfiniteData<PublishedChangesPage>
>;

/** What the attempt published, the workspace and its differences, and the passage's Library changes. */
export function FilesPanel({
  steps,
  loading,
  failed,
  onRetry,
  picked,
  changes,
}: Readonly<{
  steps: InspectionSteps | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  picked: string | undefined;
  changes: Changes;
}>) {
  if (failed) {
    return <ReadFailed onRetry={onRetry}>Files could not be read.</ReadFailed>;
  }
  if (loading || steps === undefined) {
    return <p role="status">Loading the files…</p>;
  }
  const all = attemptsOf(steps);
  const chosen = all.find((a) => a.attempt.attemptId === picked) ?? all.at(-1);
  if (chosen === undefined) {
    return <p>There are no files to show yet.</p>;
  }
  return (
    <div className="space-y-3">
      <Published attempt={chosen.attempt} />
      <ChangesList passage={chosen.step.passage} changes={changes} />
      <h3 className="font-semibold">Workspace</h3>
      {chosen.step.workspace.length === 0 ? (
        <p>This step wrote no workspace file.</p>
      ) : (
        <ul className="space-y-2">
          {chosen.step.workspace.map((file) => (
            <li key={`${file.path}:${String(file.revision)}`}>
              <p className="[overflow-wrap:anywhere]">
                {file.path} (revision {file.revision})
              </p>
              <Revision file={file} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Revision({ file }: Readonly<{ file: Workspace }>) {
  if (file.content !== 'present') {
    return <Badge variant="outline">{file.content}</Badge>;
  }
  return (
    <>
      <pre className="whitespace-pre-wrap">{file.text}</pre>
      {file.diff === null ? (
        <p>Difference unavailable: the text is too long to compare.</p>
      ) : (
        <pre aria-label={`Difference of ${file.path}`} className="text-sm">
          {file.diff
            .map(
              (d) =>
                `${{ same: ' ', added: '+', removed: '-' }[d.kind]} ${d.line}`,
            )
            .join('\n')}
        </pre>
      )}
    </>
  );
}

function ChangesList({
  passage,
  changes,
}: Readonly<{ passage: number | null; changes: Changes }>) {
  return (
    <section aria-label="Library changes" className="space-y-1">
      <h3 className="font-semibold">Library changes</h3>
      {passage === null ? (
        <p>This step has published no passage.</p>
      ) : (
        <ChangesBody changes={changes} />
      )}
    </section>
  );
}

function ChangesBody({ changes }: Readonly<{ changes: Changes }>) {
  if (changes.isError) {
    return (
      <ReadFailed
        onRetry={() => {
          changes.refetch().catch(() => undefined);
        }}
      >
        Library changes could not be read.
      </ReadFailed>
    );
  }
  if (changes.isPending) {
    return <p role="status">Loading the Library changes…</p>;
  }
  const items = changes.data.pages.flatMap((page) => page.items);
  return (
    <>
      {items.length === 0 ? <p>No Library document changed.</p> : null}
      <ul>
        {items.map((c) => (
          <li key={c.documentId} className="[overflow-wrap:anywhere]">
            {c.kind}: {c.after ?? c.before}
            {c.before !== null && c.after !== null && c.before !== c.after
              ? ` (was ${c.before})`
              : ''}
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        Document bodies and differences: unavailable, not disclosed by
        inspection.
      </p>
      {changes.hasNextPage ? (
        <button
          type="button"
          className="text-link underline underline-offset-4"
          onClick={() => {
            changes.fetchNextPage().catch(() => undefined);
          }}
        >
          More Library changes
        </button>
      ) : null}
    </>
  );
}

function Published({ attempt }: Readonly<{ attempt: Attempt }>) {
  return (
    <>
      <h3 className="font-semibold">Published</h3>
      {attempt.published.length === 0 ? (
        <p>This attempt published no document.</p>
      ) : (
        <ul>
          {attempt.published.map((p) => (
            <li key={p.path} className="[overflow-wrap:anywhere]">
              {p.path} (version {p.version})
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
