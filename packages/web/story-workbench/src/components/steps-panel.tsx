import type { InspectionSteps } from '@offscreen/story-play/schemas';
import {
  Badge,
  Button,
  Field,
  FieldDescription,
  FieldLabel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@offscreen/design-system';
import { useId } from 'react';
import { type Attempt, isSettled, type ListedAttempt } from '../attempts';
import type { LivePreview } from '../frames';
import { EvidenceText } from './evidence-text';

type Step = InspectionSteps[number];
type Coverage = Attempt['coverage']['calls'];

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

interface StepsPanelProps {
  attempts: readonly ListedAttempt[];
  /** Absent only while there is no attempt. */
  chosen: ListedAttempt | undefined;
  /** Whether the latest attempt is shown because none was picked. */
  following: boolean;
  onPick: (attemptId: string | undefined) => void;
  /** Of the chosen attempt. */
  preview: LivePreview;
  /** Of the step that was prepared, if the story has one. */
  prepared?: Step['prepared'];
}

/** The prepared setup, and the chosen attempt: its state, calls and configuration, and the preview. */
export function StepsPanel({ prepared, ...props }: StepsPanelProps) {
  if (!prepared && !props.chosen) {
    return <p>The Storyteller has not worked on this story yet.</p>;
  }
  return (
    <div className="space-y-3">
      {prepared && <PreparedSetup published={prepared.published} />}
      {props.chosen && <ChosenAttempt {...props} chosen={props.chosen} />}
    </div>
  );
}

/** A step that no model ran, said so that it is not taken for one that nobody ran (SWB-44). */
function PreparedSetup({ published }: NonNullable<Step['prepared']>) {
  return (
    <section aria-label="Prepared setup" className="space-y-1">
      <h3 className="font-semibold">Prepared setup</h3>
      <p>The setup was prepared: no model wrote it. It published:</p>
      <ul>
        {published.map(({ path, version }) => (
          <li key={path} className="wrap-anywhere">
            <span dir="auto">{path}</span> (version {version})
          </li>
        ))}
      </ul>
    </section>
  );
}

function ChosenAttempt({
  attempts,
  chosen: { step, attempt },
  following,
  onPick,
  preview,
}: Omit<StepsPanelProps, 'prepared' | 'chosen'> & { chosen: ListedAttempt }) {
  return (
    <>
      <AttemptSelect
        attempts={attempts}
        value={attempt.attemptId}
        following={following}
        onPick={onPick}
      />
      <AttemptView step={step} attempt={attempt} />
      <Configuration configuration={step.configuration} />
      <PreviewPane preview={preview} />
    </>
  );
}

interface AttemptSelectProps extends Pick<
  StepsPanelProps,
  'attempts' | 'following' | 'onPick'
> {
  value: string;
}

function AttemptSelect({
  attempts,
  value,
  following,
  onPick,
}: AttemptSelectProps) {
  const items = attempts.map(({ attempt }, index) => ({
    value: attempt.attemptId,
    label: `Attempt ${String(index + 1)}: ${attempt.state}`,
  }));
  return (
    <Field>
      <FieldLabel>Attempt</FieldLabel>
      <Select
        items={items}
        value={value}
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
        <Button
          variant="outline"
          className="w-fit"
          onClick={() => {
            onPick(undefined);
          }}
        >
          Follow the latest
        </Button>
      )}
    </Field>
  );
}

function Missing({ coverage, none }: { coverage: Coverage; none: string }) {
  return coverage === 'recorded' ? (
    <p>{none}</p>
  ) : (
    <Badge variant="outline">{coverage}</Badge>
  );
}

function AttemptView({ step, attempt }: { step: Step; attempt: Attempt }) {
  return (
    <section aria-label="Attempt" className="space-y-3">
      <p>
        <Badge>{attempt.state}</Badge>{' '}
        {attempt.failure !== null && `Failure: ${attempt.failure}. `}
        {isSettled(attempt) ? 'Expense' : 'Booked so far'}: {attempt.expense}{' '}
        microusd
        {step.mode === 'scripted' && ' (synthetic: scripted run)'}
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
              <EvidenceText text={call.input} content={call.inputContent} />
              {call.output === null || call.outputContent === null ? (
                <p>No result was recorded.</p>
              ) : (
                <EvidenceText text={call.output} content={call.outputContent} />
              )}
              <SentWith sentWith={call.sentWith} />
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

/** The identities and settings of one call's request, as recorded (SWB-45). */
function SentWith({ sentWith }: Pick<Attempt['calls'][number], 'sentWith'>) {
  const labelId = useId();
  if (sentWith === null) {
    return <p className="text-sm">Sent with: not recorded.</p>;
  }
  const { instructions, model, tools, output, settings } = sentWith;
  const lines = [
    ...Object.entries(instructions).map(
      ([name, id]) => `instructions ${name}: ${id}`,
    ),
    `model: ${model}`,
    ...(tools.length === 0 ? ['tools: none offered'] : []),
    ...tools.map(({ name, digest }) => `tool ${name}: ${digest}`),
    ...(output === undefined ? [] : [`output specification: ${output}`]),
    ...Object.entries(settings).map(
      ([name, value]) => `${name}: ${JSON.stringify(value)}`,
    ),
  ];
  return (
    <div className="text-sm wrap-anywhere">
      <p id={labelId}>Sent with:</p>
      <ul aria-labelledby={labelId}>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

/** What the step captured when it was created (SP-146). */
function Configuration({ configuration }: Pick<Step, 'configuration'>) {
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
        {configuration.ownStorytellerPrompt &&
          ', with the story’s own storyteller prompt'}
      </p>
    </section>
  );
}

/** The status stays, so that a screen reader hears it change (SWB-38). */
function PreviewPane({ preview }: Pick<StepsPanelProps, 'preview'>) {
  const text =
    preview !== 'unavailable' && !preview?.interrupted
      ? preview?.text
      : undefined;
  return (
    <section className="space-y-2">
      <h3 className="font-semibold">Live preview (provisional)</h3>
      <p role="status">{previewNote(preview)}</p>
      {text !== undefined && <EvidenceText text={text} content="present" />}
    </section>
  );
}

function previewNote(preview: LivePreview): string {
  if (preview === 'unavailable') {
    return 'The preview is unavailable.';
  }
  if (!preview) {
    return 'No preview yet.';
  }
  if (preview.interrupted) {
    return 'The preview was interrupted.';
  }
  return preview.firstPiece > 1
    ? 'Earlier text of this preview is missing.'
    : '';
}
