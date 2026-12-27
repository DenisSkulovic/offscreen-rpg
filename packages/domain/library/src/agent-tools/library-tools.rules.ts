import type { EditionRef } from '@offscreen/document-collections';
import type { LibraryToolScope } from './library-tools.types.js';

export function chooseLibrary(
  _scope: LibraryToolScope,
  _library?: string,
): EditionRef | undefined {
  return undefined;
}

export const refuse = (_code: string): never => {
  throw new Error('not built');
};
