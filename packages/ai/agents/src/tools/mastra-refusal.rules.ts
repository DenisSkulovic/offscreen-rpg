// Which of Mastra's own errors are refusals (AGT-64).
import type { CorrectionCode } from '../context/result-wording.rules.js';
import { LocalToolRefusal } from './invocation.errors.js';

/** Mastra's own refusal errors by class name; the name survives a second copy of `@mastra/core` where `instanceof` would not. */
const MASTRA_REFUSALS: Readonly<Record<string, CorrectionCode>> = {
  FileNotFoundError: 'file-not-found',
  DirectoryNotFoundError: 'directory-not-found',
  FileExistsError: 'file-exists',
  IsDirectoryError: 'is-directory',
  NotDirectoryError: 'not-directory',
  DirectoryNotEmptyError: 'directory-not-empty',
  FileReadRequiredError: 'read-required',
  StaleFileError: 'stale-file',
  WorkspaceReadOnlyError: 'read-only',
};

/**
 * The refusal for one of Mastra's own errors, matched by class name: `PermissionError` is never `denied`.
 * A host error that only inherits Mastra's `FilesystemError` (and its name) is not Mastra's own.
 */
export function mastraRefusal(error: unknown): LocalToolRefusal | undefined {
  const name: unknown =
    typeof error === 'object' && error !== null
      ? Reflect.get(error, 'name')
      : undefined;
  if (name === 'PermissionError') {
    return new LocalToolRefusal('failed', 'permission-error');
  }
  const code = typeof name === 'string' ? MASTRA_REFUSALS[name] : undefined;
  return code === undefined
    ? undefined
    : new LocalToolRefusal('recoverable', code);
}
