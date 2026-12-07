import type { CatalogueProfiles } from '@offscreen/story-play/schemas';

export function ProfileSelect({
  profiles,
  value,
  onChange,
}: Readonly<{
  profiles: CatalogueProfiles;
  value: string;
  onChange: (profileId: string) => void;
}>) {
  return (
    <div className="space-y-1">
      <label className="block space-y-1">
        <span className="font-medium">Storyteller</span>
        <select
          className="w-full rounded-lg border bg-background p-2"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          {value === '' ? <option value="">Choose a storyteller</option> : null}
          {profiles.items.map((profile) => (
            <option key={profile.profileId} value={profile.profileId}>
              {profile.name}
            </option>
          ))}
        </select>
      </label>
      {value === '' && profiles.default === null ? (
        <p role="alert">
          The default storyteller is unavailable; choose one to continue
        </p>
      ) : null}
    </div>
  );
}
