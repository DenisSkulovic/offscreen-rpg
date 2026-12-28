import type { LibraryPage } from '@offscreen/story-play/schemas';
import { archiveHref, type OpenedVersion } from '../address';
import { SelectionLink } from './selection-link';

type DocumentSummary = LibraryPage['items'][number];

interface DocumentTreeProps {
  storyId: string;
  passage: number;
  open: OpenedVersion | undefined;
  documents: readonly DocumentSummary[];
}

/** The documents as a tree of their paths. */
export function DocumentTree({ documents, ...props }: DocumentTreeProps) {
  return <FolderList folder={buildFolderTree(documents)} {...props} />;
}

interface Folder {
  folders: Map<string, Folder>;
  files: { name: string; document: DocumentSummary }[];
}

function FolderList({
  folder,
  ...props
}: Omit<DocumentTreeProps, 'documents'> & { folder: Folder }) {
  const { storyId, passage, open } = props;
  return (
    <ul className="space-y-1 ps-3">
      {[...folder.folders].map(([name, child]) => (
        <li key={`folder:${name}`}>
          <span dir="auto" className="font-medium wrap-anywhere">
            {name}/
          </span>
          <FolderList folder={child} {...props} />
        </li>
      ))}
      {folder.files.map(({ name, document }) => (
        <li key={document.documentId} data-document={document.documentId}>
          <SelectionLink
            href={archiveHref(storyId, { passage, open: document })}
            current={document.documentId === open?.documentId}
          >
            <span dir="auto">{name}</span>
            {document.atHand && ' (at hand)'}
          </SelectionLink>
        </li>
      ))}
    </ul>
  );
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
      const next = folder.folders.get(part) ?? emptyFolder();
      folder.folders.set(part, next);
      folder = next;
    }
    folder.files.push({ name, document });
  }
  return root;
}
