import { useId } from 'react';
import {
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
export function adjustableDomains(experience: Experience): InventionDomain[] {
  return INVENTION_DOMAINS.filter((domain) =>
    experience.adjustments.includes(`invention.${domain}`),
  );
}

/** The invention levels the participant chose, over the experience's recommendation. */
export function chosenInvention(
  experience: Experience,
  chosen: Partial<Invention>,
): Invention {
  return { ...experience.recommendedInvention, ...chosen };
}

/** One level choice for each exposed domain, up to the experience's maximum. */
export function ExperienceAdjustments({
  experience,
  chosen,
  onChange,
}: Readonly<{
  experience: Experience;
  chosen: Partial<Invention>;
  onChange: (next: Partial<Invention>) => void;
}>) {
  const id = useId();
  const domains = adjustableDomains(experience);
  if (domains.length === 0) {
    return null;
  }
  const current = chosenInvention(experience, chosen);
  return (
    <fieldset className="space-y-3">
      <legend className="font-medium">What you can adjust</legend>
      {domains.map((domain) => {
        const levels = INVENTION_LEVELS.filter(
          (level) => rank(level) <= rank(experience.inventionMaximum[domain]),
        ).map((level) => ({ value: level, label: level }));
        return (
          <div key={domain} className="space-y-1">
            <Label htmlFor={`${id}-${domain}`}>{DOMAIN_LABELS[domain]}</Label>
            <Select
              items={levels}
              value={current[domain]}
              onValueChange={(next) => {
                if (next !== null) {
                  onChange({ ...chosen, [domain]: next });
                }
              }}
            >
              <SelectTrigger id={`${id}-${domain}`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {levels.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        );
      })}
    </fieldset>
  );
}
