import type { InspectionSteps } from '@offscreen/story-play/schemas';
import {
  Button,
  Loading,
  ReadFailure,
  Skeleton,
} from '@offscreen/design-system';
import type { Attempt, ListedAttempt } from '../attempts';
import type { InspectionEvidence } from '../hooks/use-inspection-evidence';
import { EvidenceText } from './evidence-text';

type Workspace = InspectionSteps[number]['workspace'][number];
type Changes = InspectionEvidence['changes'];

interface FilesPanelProps {
  /** Absent while the story has no attempt. */
  chosen: ListedAttempt | undefined;
  changes: Changes;
}

/** What the attempt published, the workspace and its differences, and the passage's Library changes. */
export function FilesPanel({ chosen, changes }: FilesPanelProps) {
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
              <p className="wrap-anywhere">
                <span dir="auto">{file.path}</span> (revision {file.revision})
              </p>
              <Revision file={file} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Revision({ file }: { file: Workspace }) {
  return (
    <>
      <EvidenceText text={file.text} content={file.content} />
      {file.content === 'present' && <Difference file={file} />}
    </>
  );
}

function Difference({ file: { path, diff } }: { file: Workspace }) {
  if (diff === null) {
    return <p>Difference unavailable: the text is too long to compare.</p>;
  }
  return (
    <pre dir="auto" aria-label={`Difference of ${path}`} className="text-sm">
      {diff
        .map(
          (d) => `${{ same: ' ', added: '+', removed: '-' }[d.kind]} ${d.line}`,
        )
        .join('\n')}
    </pre>
  );
}

interface ChangesListProps {
  passage: number | null;
  changes: Changes;
}

function ChangesList({ passage, changes }: ChangesListProps) {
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

function ChangesBody({ changes }: { changes: Changes }) {
  // Refused first: a failure hides the earlier rows (SWB-16).
  if (changes.isError) {
    return (
      <ReadFailure
        title="Library changes could not be read."
        onRetry={changes.refetch}
        retrying={changes.isFetching}
      />
    );
  }
  if (changes.isPending) {
    return (
      <Loading label="Loading the Library changes">
        <Skeleton className="h-16 w-full" />
      </Loading>
    );
  }
  const items = changes.data.pages.flatMap((page) => page.items);
  return (
    <>
      {items.length === 0 && <p>No Library document changed.</p>}
      <ul>
        {items.map((c) => (
          <li key={c.documentId} className="wrap-anywhere">
            {c.kind}: <span dir="auto">{c.after ?? c.before}</span>
            {c.before !== null && c.after !== null && c.before !== c.after && (
              <>
                {' '}
                (was <span dir="auto">{c.before}</span>)
              </>
            )}
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        Document bodies and differences: unavailable, not disclosed by
        inspection.
      </p>
      {changes.hasNextPage && (
        <Button
          variant="outline"
          pending={changes.isFetchingNextPage}
          onClick={() => {
            changes.fetchNextPage().catch(() => undefined);
          }}
        >
          More Library changes
        </Button>
      )}
    </>
  );
}

function Published({ attempt }: { attempt: Attempt }) {
  return (
    <>
      <h3 className="font-semibold">Published</h3>
      {attempt.published.length === 0 ? (
        <p>This attempt published no document.</p>
      ) : (
        <ul>
          {attempt.published.map((p) => (
            <li key={p.path} className="wrap-anywhere">
              <span dir="auto">{p.path}</span> (version {p.version})
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
