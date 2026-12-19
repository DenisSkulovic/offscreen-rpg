import { useId } from 'react';
import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@offscreen/design-system';
import type { CatalogueProfiles } from '@offscreen/story-play/renewal/schemas';

export function ProfileSelect({
  profiles,
  value,
  onChange,
}: Readonly<{
  profiles: CatalogueProfiles;
  value: string;
  onChange: (profileId: string) => void;
}>) {
  const id = useId();
  const fallback = profiles.items.find(
    (profile) => profile.profileId === profiles.default?.profileId,
  );
  const items = profiles.items.map((profile) => ({
    value: profile.profileId,
    label: profile.name,
  }));
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>Storyteller (optional)</Label>
      <Select
        items={items}
        value={value === '' ? null : value}
        onValueChange={(next) => {
          if (next !== null) {
            onChange(next);
          }
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue
            placeholder={
              fallback ? `Default: ${fallback.name}` : 'Default storyteller'
            }
          />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value === '' && profiles.default === null ? (
        <p className="text-sm">
          The default storyteller is unavailable; choose one to continue.
        </p>
      ) : null}
    </div>
  );
}
