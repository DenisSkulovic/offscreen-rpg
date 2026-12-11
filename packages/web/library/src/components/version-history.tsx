import { Button } from '@offscreen/design-system';
import type { ArchiveHistory } from '@offscreen/story-play/schemas';

type Version = ArchiveHistory['versions'][number];

export function VersionHistory({
  versions,
  selected,
  onSelect,
  onMore,
}: Readonly<{
  versions: readonly Version[];
  selected: string;
  onSelect: (version: Version) => void;
  onMore: (() => void) | undefined;
}>) {
  return (
    <section aria-label="Version history" className="space-y-2">
      <h2 className="font-semibold">Version history</h2>
      <ul className="space-y-1">
        {versions.map((version) => (
          <li key={`${version.versionId}:${version.fromEdition}`}>
            <Button
              type="button"
              variant="link"
              className="h-auto min-h-6 justify-start px-0 text-left whitespace-normal break-all underline aria-[current=true]:font-semibold"
              aria-current={version.versionId === selected}
              onClick={() => onSelect(version)}
            >
              Edition {version.fromEdition}: {version.path}
            </Button>
          </li>
        ))}
      </ul>
      {onMore && (
        <Button type="button" variant="outline" onClick={onMore}>
          Older versions
        </Button>
      )}
    </section>
  );
}
