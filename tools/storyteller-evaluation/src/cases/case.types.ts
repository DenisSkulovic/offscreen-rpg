/** What stands at a path below a folder; a symbolic link is `other`. */
export interface FolderEntry {
  readonly path: string;
  readonly kind: 'file' | 'folder' | 'other';
}

export const CONTENT_FILE = 'case.json';
export const ANSWER_FILE = 'answers/meets.json';
