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
import type { CatalogueExperiences } from '@offscreen/story-play/schemas';
import {
  INVENTION_DOMAINS,
  INVENTION_LEVELS,
  rank,
  type Invention,
  type InventionDomain,
  type InventionLevel,
} from '@offscreen/stories/schemas';

type Experience = CatalogueExperiences['items'][number];

const DOMAIN_LABELS: Record<InventionDomain, string> = {
  characters: 'Characters',
  places: 'Places',
  groups: 'Groups',
  worldElements: 'World elements',
  history: 'History',
};

/** The invention domains the experience lets the participant adjust (SP-13). */
function adjustableDomains(experience: Experience): InventionDomain[] {
  return INVENTION_DOMAINS.filter((domain) =>
    experience.adjustments.includes(`invention.${domain}`),
  );
}

/** The invention levels the participant chose, over the experience's recommendation. */
function chosenInvention(
  experience: Experience,
  chosen: Partial<Invention>,
): Invention {
  return { ...experience.recommendedInvention, ...chosen };
}

/** What the experience fixes for the whole story: every domain the participant cannot adjust. */
function Fixed({ experience }: Readonly<{ experience: Experience }>) {
  const adjustable = adjustableDomains(experience);
  const fixed = INVENTION_DOMAINS.filter(
    (domain) => !adjustable.includes(domain),
  );
  return (
    <fieldset className="space-y-1">
      <legend className="font-medium">Fixed for the whole story</legend>
      <ul className="text-sm">
        {fixed.map((domain) => (
          <li key={domain}>
            {DOMAIN_LABELS[domain]}: {experience.recommendedInvention[domain]}
            {experience.locks.includes(`invention.${domain}`)
              ? ' (locked)'
              : ''}
          </li>
        ))}
        {experience.adjustments.includes('writer-settings') ? null : (
          <li>Writing settings</li>
        )}
      </ul>
    </fieldset>
  );
}

function LevelSelect({
  id,
  domain,
  experience,
  value,
  onChange,
}: Readonly<{
  id: string;
  domain: InventionDomain;
  experience: Experience;
  value: InventionLevel;
  onChange: (level: InventionLevel) => void;
}>) {
  const levels = INVENTION_LEVELS.filter(
    (level) => rank(level) <= rank(experience.inventionMaximum[domain]),
  ).map((level) => ({ value: level, label: level }));
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{DOMAIN_LABELS[domain]}</Label>
      <Select
        items={levels}
        value={value}
        onValueChange={(next) => {
          if (next !== null) {
            onChange(next);
          }
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {levels.map((level) => (
            <SelectItem key={level.value} value={level.value}>
              {level.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** What the experience fixes, and one control for each adjustment it exposes (SP-13). */
export function ExperienceAdjustments({
  experience,
  chosen,
  onChange,
  tone,
  onTone,
}: Readonly<{
  experience: Experience;
  chosen: Partial<Invention>;
  onChange: (next: Partial<Invention>) => void;
  tone: string;
  onTone: (next: string) => void;
}>) {
  const id = useId();
  const domains = adjustableDomains(experience);
  const current = chosenInvention(experience, chosen);
  return (
    <div className="space-y-4">
      <Fixed experience={experience} />
      {domains.length === 0 &&
      !experience.adjustments.includes('writer-settings') ? null : (
        <fieldset className="space-y-3">
          <legend className="font-medium">What you can adjust</legend>
          {experience.adjustments.includes('writer-settings') ? (
            <div className="space-y-1">
              <Label htmlFor={`${id}-tone`}>Tone</Label>
              <Input
                id={`${id}-tone`}
                value={tone}
                placeholder="Comma-separated, such as wry, quiet"
                onChange={(event) => {
                  onTone(event.target.value);
                }}
              />
            </div>
          ) : null}
          {domains.map((domain) => (
            <LevelSelect
              key={domain}
              id={`${id}-${domain}`}
              domain={domain}
              experience={experience}
              value={current[domain]}
              onChange={(level) => {
                onChange({ ...chosen, [domain]: level });
              }}
            />
          ))}
        </fieldset>
      )}
    </div>
  );
}
