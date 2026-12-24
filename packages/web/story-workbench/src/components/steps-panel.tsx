import type { ReactNode } from 'react';
import type { InspectionSteps } from '@offscreen/story-play/schemas';
import {
  Badge,
  Field,
  FieldDescription,
  FieldLabel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@offscreen/design-system';
import type { Attempt, ListedAttempt } from '../attempts';
import type { Preview } from '../frames';
import type { DevConnection } from '../dev-stream';
import { ReadFailed } from './read-state';

type Step = InspectionSteps[number];
type Coverage = Attempt['coverage']['calls'];
type ContentState = Attempt['calls'][number]['inputContent'];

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

/**
 * The chosen attempt of the story: its state, calls and configuration, and the live preview.
 * Evidence text is always literal text (SWB-14).
 */
export function StepsPanel({
  attempts,
  chosen,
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
  /** Absent until the steps are read. */
  attempts: readonly ListedAttempt[] | undefined;
  chosen: ListedAttempt | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => Promise<unknown>;
  picked: string | undefined;
  onPick: (attemptId: string | undefined) => void;
}>) {
  if (failed) {
    return <ReadFailed onRetry={onRetry}>Steps could not be read.</ReadFailed>;
  }
  if (loading || attempts === undefined) {
    return <p role="status">Loading the steps…</p>;
  }
  if (attempts.length === 0) {
    return <p>The Storyteller has not worked on this story yet.</p>;
  }
  return (
    <div className="space-y-3">
      <AttemptSelect
        all={attempts}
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
  all: readonly ListedAttempt[];
  value: string | undefined;
  following: boolean;
  onPick: (attemptId: string | undefined) => void;
}>) {
  const items = all.map(({ attempt }, index) => ({
    value: attempt.attemptId,
    label: `Attempt ${String(index + 1)}: ${attempt.state}`,
  }));
  return (
    <Field>
      <FieldLabel>Attempt</FieldLabel>
      <Select
        items={items}
        value={value ?? null}
        onValueChange={(attemptId) => {
          onPick(attemptId ?? undefined);
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {following ? (
        <FieldDescription>Following the latest.</FieldDescription>
      ) : (
        <button
          type="button"
          className="w-fit text-left text-sm text-link underline underline-offset-4"
          onClick={() => {
            onPick(undefined);
          }}
        >
          Follow the latest
        </button>
      )}
    </Field>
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
      <p className="wrap-anywhere">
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
