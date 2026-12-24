import type { LibraryPage } from '@offscreen/story-play/schemas';
import { archiveHref, type OpenedVersion } from '../address';
import { SelectionLink } from './selection-link';

type DocumentSummary = LibraryPage['items'][number];
interface Folder {
  folders: Map<string, Folder>;
  files: [string, DocumentSummary][];
}

const emptyFolder = (): Folder => ({ folders: new Map(), files: [] });

/** Folders come from the document paths alone. */
function buildFolderTree(documents: readonly DocumentSummary[]): Folder {
  const root = emptyFolder();
  for (const document of documents) {
    const parts = document.path.split('/').filter(Boolean);
    const name = parts.pop() ?? document.path;
    let folder = root;
    for (const part of parts) {
      let next = folder.folders.get(part);
      if (!next) {
        next = emptyFolder();
        folder.folders.set(part, next);
      }
      folder = next;
    }
    folder.files.push([name, document]);
  }
  return root;
}

interface TreeProps {
  storyId: string;
  passage: number;
  open: OpenedVersion | undefined;
}

function FolderList({ folder, ...props }: TreeProps & { folder: Folder }) {
  return (
    <ul className="space-y-1 pl-3">
      {[...folder.folders].map(([name, child]) => (
        <li key={`folder:${name}`}>
          <span className="font-medium [overflow-wrap:anywhere]">{name}/</span>
          <FolderList folder={child} {...props} />
        </li>
      ))}
      {folder.files.map(([name, document]) => (
        <li key={document.documentId}>
          <SelectionLink
            href={archiveHref(props.storyId, {
              passage: props.passage,
              open: {
                documentId: document.documentId,
                versionId: document.versionId,
              },
            })}
            isCurrent={document.documentId === props.open?.documentId}
          >
            {name}
            {document.atHand ? ' (at hand)' : ''}
          </SelectionLink>
        </li>
      ))}
    </ul>
  );
}

export function DocumentTree({
  documents,
  ...props
}: TreeProps & { documents: readonly DocumentSummary[] }) {
  return <FolderList folder={buildFolderTree(documents)} {...props} />;
}
