import { Checkbox, Field, FieldLabel } from '@offscreen/design-system';
import type { StartDraft } from '../start.types';

type Choices = Pick<StartDraft, 'inspect' | 'scripted'>;

interface DeveloperOptionsProps {
  /** What the server offers a developer. */
  offered: Choices;
  draft: Choices;
  onChange: (patch: Partial<Choices>) => void;
}

export function DeveloperOptions({
  offered,
  draft,
  onChange,
}: DeveloperOptionsProps) {
  return (
    <>
      {offered.inspect && (
        <DeveloperOption
          label="Inspect (developer)"
          checked={draft.inspect}
          onChange={(inspect) => {
            onChange({ inspect });
          }}
        />
      )}
      {offered.scripted && (
        <DeveloperOption
          label="Scripted run (developer)"
          checked={draft.scripted}
          onChange={(scripted) => {
            onChange({ scripted });
          }}
        />
      )}
      {draft.scripted && (
        <p className="text-sm text-muted-foreground">
          Scripted mode (development only): writer steps use the built-in
          scripted model, not a live provider.
        </p>
      )}
    </>
  );
}

function DeveloperOption({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Field orientation="horizontal">
      <Checkbox checked={checked} onCheckedChange={onChange} />
      <FieldLabel>{label}</FieldLabel>
    </Field>
  );
}
