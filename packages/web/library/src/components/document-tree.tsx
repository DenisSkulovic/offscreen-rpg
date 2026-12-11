import { Button } from '@offscreen/design-system';
import type { ArchivePage } from '@offscreen/story-play/schemas';

type Item = ArchivePage['items'][number];
type Folder = { folders: Map<string, Folder>; files: [string, Item][] };

const emptyFolder = (): Folder => ({ folders: new Map(), files: [] });

/** Folders come from the document paths alone. */
function treeOf(items: readonly Item[]): Folder {
  const root = emptyFolder();
  for (const item of items) {
    const parts = item.path.split('/').filter(Boolean);
    const name = parts.pop() ?? item.path;
    let folder = root;
    for (const part of parts) {
      let next = folder.folders.get(part);
      if (!next) {
        folder.folders.set(part, (next = emptyFolder()));
      }
      folder = next;
    }
    folder.files.push([name, item]);
  }
  return root;
}

type Choose = {
  selected: string | undefined;
  onSelect: (item: Item) => void;
};

function Level({ folder, selected, onSelect }: Choose & { folder: Folder }) {
  return (
    <ul className="space-y-1 pl-3">
      {[...folder.folders].map(([name, child]) => (
        <li key={`folder:${name}`}>
          <span className="font-medium break-all">{name}/</span>
          <Level folder={child} selected={selected} onSelect={onSelect} />
        </li>
      ))}
      {folder.files.map(([name, item]) => (
        <li key={item.documentId}>
          <Button
            type="button"
            variant="link"
            className="h-auto min-h-6 justify-start px-0 text-left whitespace-normal break-all underline aria-[current=true]:font-semibold"
            aria-current={item.documentId === selected}
            onClick={() => onSelect(item)}
          >
            {name}
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function DocumentTree({
  items,
  selected,
  onSelect,
}: Choose & { items: readonly Item[] }) {
  return (
    <nav aria-label="Documents">
      <Level folder={treeOf(items)} selected={selected} onSelect={onSelect} />
    </nav>
  );
}
