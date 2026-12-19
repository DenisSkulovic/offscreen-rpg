import { useId } from 'react';
import {
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@offscreen/design-system';
import type { Customization } from '@offscreen/story-play/renewal/schemas';
import { CREATIVE_SETTINGS_LIMITS } from '@offscreen/stories/schemas';

type Overrides = Customization['overrides'];

/** What the participant typed for the five writer-facing settings. */
export interface WritingDraft {
  toneTags: string;
  toneGuidance: string;
  activityTags: string;
  activityGuidance: string;
  rhythm: Rhythm | '';
  rhythmGuidance: string;
  initiative: Initiative | '';
  initiativeGuidance: string;
  surpriseGuidance: string;
}

export const EMPTY_WRITING: WritingDraft = {
  toneTags: '',
  toneGuidance: '',
  activityTags: '',
  activityGuidance: '',
  rhythm: '',
  rhythmGuidance: '',
  initiative: '',
  initiativeGuidance: '',
  surpriseGuidance: '',
};

const L = CREATIVE_SETTINGS_LIMITS;
const RHYTHMS = ['quiet', 'balanced', 'eventful'] as const;
const INITIATIVES = ['respond', 'cultivate', 'directed', 'none'] as const;
type Rhythm = (typeof RHYTHMS)[number];
type Initiative = (typeof INITIATIVES)[number];

function tagsOf(text: string): string[] {
  return [
    ...new Set(
      text
        .split(',')
        .map((tag) => tag.trim())
        .filter((tag) => tag !== ''),
    ),
  ];
}

function tagsFit(tags: string[], limit: { tags: number; tagUnits: number }) {
  return (
    tags.length <= limit.tags && tags.every((t) => t.length <= limit.tagUnits)
  );
}

/** The settings to send, or null when an entry is over its limit. Empty settings are left out. */
export function overridesOf(draft: WritingDraft): Overrides | null {
  const tone = tagsOf(draft.toneTags);
  const activity = tagsOf(draft.activityTags);
  if (!tagsFit(tone, L.tone) || !tagsFit(activity, L.activityEmphasis)) {
    return null;
  }
  const guided = (text: string) => (text === '' ? {} : { guidance: text });
  return {
    ...(tone.length > 0 || draft.toneGuidance !== ''
      ? { tone: { tags: tone, ...guided(draft.toneGuidance) } }
      : {}),
    ...(activity.length > 0 || draft.activityGuidance !== ''
      ? {
          activityEmphasis: {
            ordered: activity,
            ...guided(draft.activityGuidance),
          },
        }
      : {}),
    ...(draft.rhythm === ''
      ? {}
      : {
          dramaticRhythm: {
            policy: draft.rhythm,
            ...guided(draft.rhythmGuidance),
          },
        }),
    ...(draft.initiative === ''
      ? {}
      : {
          narrativeInitiative: {
            policy: draft.initiative,
            ...guided(draft.initiativeGuidance),
          },
        }),
    ...(draft.surpriseGuidance === ''
      ? {}
      : { surpriseCharacter: { guidance: draft.surpriseGuidance } }),
  };
}

function TextField({
  label,
  value,
  max,
  hint,
  onChange,
}: Readonly<{
  label: string;
  value: string;
  max: number;
  hint?: string;
  onChange: (next: string) => void;
}>) {
  const id = useId();
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        maxLength={max}
        placeholder={hint}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </div>
  );
}

function PolicyField<T extends string>({
  label,
  values,
  value,
  onChange,
}: Readonly<{
  label: string;
  values: readonly T[];
  value: T | '';
  onChange: (next: T | '') => void;
}>) {
  const id = useId();
  const items = [
    { value: 'unset', label: 'No preference' },
    ...values.map((v) => ({ value: v, label: v })),
  ];
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Select
        items={items}
        value={value === '' ? 'unset' : value}
        onValueChange={(next) => {
          if (next !== null) {
            onChange(values.find((v) => v === next) ?? '');
          }
        }}
      >
        <SelectTrigger id={id} className="w-full">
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
    </div>
  );
}

interface EditorProps {
  value: WritingDraft;
  set: (key: keyof WritingDraft) => (text: string) => void;
}

function TagFields({ value, set }: Readonly<EditorProps>) {
  const hint = 'Comma-separated, such as wry, quiet';
  return (
    <>
      <TextField
        label="Tone"
        value={value.toneTags}
        max={400}
        hint={hint}
        onChange={set('toneTags')}
      />
      <TextField
        label="Tone guidance"
        value={value.toneGuidance}
        max={L.tone.guidanceUnits}
        onChange={set('toneGuidance')}
      />
      <TextField
        label="Activity emphasis"
        value={value.activityTags}
        max={300}
        hint={hint}
        onChange={set('activityTags')}
      />
      <TextField
        label="Activity emphasis guidance"
        value={value.activityGuidance}
        max={L.activityEmphasis.guidanceUnits}
        onChange={set('activityGuidance')}
      />
    </>
  );
}

function PolicyFields({
  value,
  set,
  onChange,
}: Readonly<EditorProps & { onChange: (next: WritingDraft) => void }>) {
  return (
    <>
      <PolicyField
        label="Dramatic rhythm"
        values={RHYTHMS}
        value={value.rhythm}
        onChange={(next) => {
          onChange({ ...value, rhythm: next });
        }}
      />
      <TextField
        label="Dramatic rhythm guidance"
        value={value.rhythmGuidance}
        max={L.dramaticRhythm.guidanceUnits}
        onChange={set('rhythmGuidance')}
      />
      <PolicyField
        label="Narrative initiative"
        values={INITIATIVES}
        value={value.initiative}
        onChange={(next) => {
          onChange({ ...value, initiative: next });
        }}
      />
      <TextField
        label="Narrative initiative guidance"
        value={value.initiativeGuidance}
        max={L.narrativeInitiative.guidanceUnits}
        onChange={set('initiativeGuidance')}
      />
    </>
  );
}

/** One control for each writer-facing creative setting, with Stories' limits and values. */
export function WriterSettingsEditor({
  value,
  onChange,
}: Readonly<{ value: WritingDraft; onChange: (next: WritingDraft) => void }>) {
  const set = (key: keyof WritingDraft) => (text: string) => {
    onChange({ ...value, [key]: text });
  };
  return (
    <div className="space-y-3">
      <TagFields value={value} set={set} />
      <PolicyFields value={value} set={set} onChange={onChange} />
      <TextField
        label="Surprise character guidance"
        value={value.surpriseGuidance}
        max={L.surpriseCharacter.guidanceUnits}
        onChange={set('surpriseGuidance')}
      />
    </div>
  );
}
