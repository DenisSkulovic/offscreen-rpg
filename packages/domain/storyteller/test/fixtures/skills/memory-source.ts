import type { SkillSource } from '@mastra/core/workspace';

/** Read-only in-memory `SkillSource` over `{ 'dir/path': content }`; no filesystem. */
export function memorySource(files: Record<string, string>): SkillSource {
  const paths = Object.keys(files);
  const stat = (path: string, type: 'file' | 'directory') => ({
    name: path.split('/').at(-1) ?? '',
    type,
    size: type === 'file' ? Buffer.byteLength(files[path] ?? '') : 0,
    createdAt: new Date(0),
    modifiedAt: new Date(0),
  });
  const isDir = (path: string) => paths.some((p) => p.startsWith(`${path}/`));
  return {
    exists: (path) => Promise.resolve(path in files || isDir(path)),
    stat: (path) =>
      Promise.resolve(stat(path, path in files ? 'file' : 'directory')),
    readFile: (path) => {
      const content = files[path];
      if (content === undefined) {
        return Promise.reject(new Error(`ENOENT ${path}`));
      }
      return Promise.resolve(content);
    },
    readdir: (path) => {
      const names = new Map<string, 'file' | 'directory'>();
      for (const p of paths) {
        if (!p.startsWith(`${path}/`)) {
          continue;
        }
        const rest = p.slice(path.length + 1);
        const [head] = rest.split('/');
        names.set(head ?? '', rest.includes('/') ? 'directory' : 'file');
      }
      return Promise.resolve(
        [...names].map(([name, type]) => ({ name, type })),
      );
    },
    realpath: (path) => Promise.resolve(path),
  };
}

export const skillMd = (name: string, body = 'Write with restraint.\n') =>
  `---\nname: ${name}\ndescription: Craft guidance for ${name}.\n---\n${body}`;
