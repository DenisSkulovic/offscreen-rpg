import { isAbsolute, relative, sep } from 'node:path';

export function rejectPath(logicalPath: string, boundary: string): never {
  throw new Error(`Source read ${boundary}: ${logicalPath}`);
}

export function assertRelativeWithinRoot(
  root: string,
  candidate: string,
  logicalPath: string,
) {
  const fromRoot = relative(root, candidate);
  if (
    !fromRoot ||
    isAbsolute(fromRoot) ||
    fromRoot === '..' ||
    fromRoot.startsWith(`..${sep}`)
  ) {
    rejectPath(logicalPath, 'path escapes source directory');
  }
}

export function parseLogicalPath(logicalPath: string): string[] {
  if (
    !logicalPath ||
    logicalPath.includes('\0') ||
    logicalPath.includes('\\')
  ) {
    rejectPath(logicalPath || '(empty)', 'path is invalid');
  }
  if (isAbsolute(logicalPath)) {
    rejectPath(logicalPath, 'path must be relative');
  }
  const components = logicalPath.split('/');
  for (const component of components) {
    if (component === '' || component === '.' || component === '..') {
      rejectPath(logicalPath, 'path is invalid');
    }
  }
  return components;
}
