import type { InspectionSteps } from '@offscreen/story-play/renewal/schemas';
import { ReadFailed } from './read-state';
import { type Attempt, attemptsOf } from './steps-panel';

/** What the attempt published and the workspace revisions of its step (SP-140). */
export function FilesPanel({
  steps,
  loading,
  failed,
  onRetry,
  picked,
}: Readonly<{
  steps: InspectionSteps | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  picked: string | undefined;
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
              <pre className="whitespace-pre-wrap">{file.text}</pre>
            </li>
          ))}
        </ul>
      )}
    </div>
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
