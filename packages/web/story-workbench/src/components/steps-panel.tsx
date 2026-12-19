import type { InspectionSteps } from '@offscreen/story-play/renewal/schemas';
import { Badge, Label } from '@offscreen/design-system';
import { ReadFailed } from './read-state';

type Step = InspectionSteps[number];
export type Attempt = Step['attempts'][number];

/** Every attempt of the story, oldest first, with the step it belongs to. */
export const attemptsOf = (steps: InspectionSteps) =>
  steps.flatMap((step) => step.attempts.map((attempt) => ({ step, attempt })));

/** An attempt is still moving until it reaches one of these. */
const SETTLED = new Set(['published', 'failed', 'held', 'cancelled']);
/** Entries carry no id, so a key is the content plus how many identical entries came before. */
function keyed<T>(items: readonly T[], content: (item: T) => string) {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = content(item);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return { item, key: `${base}#${String(count)}` };
  });
}

export const isSettled = (attempt: Attempt) => SETTLED.has(attempt.state);

/**
 * The picked attempt, or the latest one when there is no pick or the pick is not in the story
 * (SWB-6). Evidence text is always literal text (SWB-14).
 */
export function StepsPanel({
  steps,
  loading,
  failed,
  onRetry,
  picked,
  onPick,
}: Readonly<{
  steps: InspectionSteps | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  picked: string | undefined;
  onPick: (attemptId: string | undefined) => void;
}>) {
  if (failed) {
    return <ReadFailed onRetry={onRetry}>Steps could not be read.</ReadFailed>;
  }
  if (loading || steps === undefined) {
    return <p role="status">Loading the steps…</p>;
  }
  const all = attemptsOf(steps);
  if (all.length === 0) {
    return <p>The Storyteller has not worked on this story yet.</p>;
  }
  const chosen = all.find((a) => a.attempt.attemptId === picked) ?? all.at(-1);
  return (
    <div className="space-y-3">
      <AttemptSelect
        all={all}
        value={chosen?.attempt.attemptId}
        following={picked === undefined}
        onPick={onPick}
      />
      {chosen && <AttemptView attempt={chosen.attempt} />}
      <p className="text-sm text-muted-foreground">
        Live preview is unavailable: inspection serves no preview here.
      </p>
    </div>
  );
}

function AttemptSelect({
  all,
  value,
  following,
  onPick,
}: Readonly<{
  all: ReturnType<typeof attemptsOf>;
  value: string | undefined;
  following: boolean;
  onPick: (attemptId: string | undefined) => void;
}>) {
  return (
    <div className="space-y-1">
      <Label htmlFor="workbench-attempt">Attempt</Label>
      <select
        id="workbench-attempt"
        className="w-full rounded border bg-background p-1"
        value={value}
        onChange={(event) => {
          onPick(event.target.value);
        }}
      >
        {all.map(({ attempt }, index) => (
          <option key={attempt.attemptId} value={attempt.attemptId}>
            {`Attempt ${String(index + 1)}: ${attempt.state}`}
          </option>
        ))}
      </select>
      {following ? (
        <p className="text-sm text-muted-foreground">Following the latest.</p>
      ) : (
        <button
          type="button"
          className="text-link text-sm underline underline-offset-4"
          onClick={() => {
            onPick(undefined);
          }}
        >
          Follow the latest
        </button>
      )}
    </div>
  );
}

function AttemptView({ attempt }: Readonly<{ attempt: Attempt }>) {
  return (
    <section aria-label="Attempt" className="space-y-3">
      <p>
        <Badge>{attempt.state}</Badge> Expense: {attempt.expense} microusd
      </p>
      <h3 className="font-semibold">Model calls</h3>
      {attempt.calls.length === 0 ? (
        <p>No model call was recorded.</p>
      ) : (
        <ol className="space-y-2">
          {keyed(attempt.calls, (c) => c.input).map(({ item: call, key }) => (
            <li key={key}>
              <pre className="whitespace-pre-wrap">{call.input}</pre>
              {call.output === null ? (
                <p>No result was recorded.</p>
              ) : (
                <pre className="whitespace-pre-wrap">{call.output}</pre>
              )}
            </li>
          ))}
        </ol>
      )}
      <h3 className="font-semibold">Tool calls</h3>
      {attempt.toolCalls.length === 0 ? (
        <p>No tool call was recorded.</p>
      ) : (
        <ul>
          {keyed(attempt.toolCalls, (t) => t.name).map(
            ({ item: tool, key }) => (
              <li key={key}>
                {tool.name}: {tool.state.replace('_', ' ')}
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}
