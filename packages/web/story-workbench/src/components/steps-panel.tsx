import type { ReactNode } from 'react';
import type { InspectionSteps } from '@offscreen/story-play/schemas';
import { Badge, Label } from '@offscreen/design-system';
import type { DevConnection, Preview } from '../live/use-dev-events';
import { ReadFailed } from './read-state';

type Step = InspectionSteps[number];
export type Attempt = Step['attempts'][number];
type Coverage = Attempt['coverage']['calls'];
type ContentState = Attempt['calls'][number]['inputContent'];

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
  live,
}: Readonly<{
  live: {
    connection: DevConnection;
    preview: Preview | undefined;
    unavailable: boolean;
  };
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
      {chosen && <AttemptView step={chosen.step} attempt={chosen.attempt} />}
      {chosen && <Configuration step={chosen.step} />}
      <PreviewPane live={live} attemptId={chosen?.attempt.attemptId} />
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

/** Withheld and unreadable text are named, never shown as empty (SWB-12). */
function Text({
  text,
  content,
}: Readonly<{ text: string; content: ContentState }>) {
  return content === 'present' ? (
    <pre className="whitespace-pre-wrap">{text}</pre>
  ) : (
    <Badge variant="outline">{content}</Badge>
  );
}

function Missing({
  coverage,
  none,
}: Readonly<{ coverage: Coverage; none: string }>) {
  return coverage === 'recorded' ? (
    <p>{none}</p>
  ) : (
    <Badge variant="outline">{coverage}</Badge>
  );
}

function AttemptView({
  step,
  attempt,
}: Readonly<{ step: Step; attempt: Attempt }>) {
  return (
    <section aria-label="Attempt" className="space-y-3">
      <p>
        <Badge>{attempt.state}</Badge>{' '}
        {attempt.failure === null ? null : `Failure: ${attempt.failure}. `}
        {attempt.state === 'held' ? 'Held: no reason is recorded. ' : null}
        Expense: {attempt.expense} microusd
        {step.mode === 'scripted' ? ' (synthetic: scripted run)' : ''}
      </p>
      <h3 className="font-semibold">Model calls</h3>
      {attempt.calls.length === 0 ? (
        <Missing
          coverage={attempt.coverage.calls}
          none="No model call was recorded."
        />
      ) : (
        <ol className="space-y-2">
          {keyed(attempt.calls, (c) => c.input).map(({ item: call, key }) => (
            <li key={key}>
              <Text text={call.input} content={call.inputContent} />
              {call.output === null || call.outputContent === null ? (
                <p>No result was recorded.</p>
              ) : (
                <Text text={call.output} content={call.outputContent} />
              )}
            </li>
          ))}
        </ol>
      )}
      <h3 className="font-semibold">Tool calls</h3>
      {attempt.toolCalls.length === 0 ? (
        <Missing
          coverage={attempt.coverage.toolCalls}
          none="No tool call was recorded."
        />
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

/** What the step captured when it was created (SP-146). */
function Configuration({ step }: Readonly<{ step: Step }>) {
  const { configuration } = step;
  return (
    <section aria-label="Admitted configuration" className="space-y-1">
      <h3 className="font-semibold">Admitted configuration</h3>
      <p className="text-sm text-muted-foreground">
        Configured, not proof of model input or tool use
      </p>
      <p>Configuration revision {configuration.revision}</p>
      <p className="[overflow-wrap:anywhere]">
        {configuration.profile === null
          ? 'Profile: not recorded'
          : `Profile ${configuration.profile.id} revision ${String(configuration.profile.revision)}`}
        {configuration.ownStorytellerPrompt
          ? ', with the story’s own storyteller prompt'
          : ''}
      </p>
    </section>
  );
}

function PreviewPane({
  live,
  attemptId,
}: Readonly<{
  live: Parameters<typeof StepsPanel>[0]['live'];
  attemptId: string | undefined;
}>) {
  const shown =
    live.preview?.attemptId === attemptId ? live.preview : undefined;
  let body: ReactNode = <p>No preview yet.</p>;
  if (live.connection !== 'live' || live.unavailable) {
    body = <p role="status">The preview is unavailable.</p>;
  } else if (shown?.interrupted) {
    body = <p role="status">The preview was interrupted.</p>;
  } else if (shown) {
    body = <pre className="whitespace-pre-wrap">{shown.text}</pre>;
  }
  return (
    <section className="space-y-2">
      <h3 className="font-semibold">Live preview (provisional)</h3>
      {body}
    </section>
  );
}
