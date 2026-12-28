import type { SkillSource } from '@offscreen/agents/composition';

export const skillMd = (name: string) =>
  `---\nname: ${name}\ndescription: Craft guidance for ${name}.\n---\nWrite with restraint.\n`;

/** A read-only source of one skill that is its `SKILL.md` alone; no filesystem. */
export function skillSource(name: string): SkillSource {
  const file = `${name}/SKILL.md`;
  const content = skillMd(name);
  const stat = (path: string) => ({
    name: path.split('/').at(-1) ?? '',
    type: path === file ? ('file' as const) : ('directory' as const),
    size: path === file ? Buffer.byteLength(content) : 0,
    createdAt: new Date(0),
    modifiedAt: new Date(0),
  });
  return {
    exists: (path) => Promise.resolve(path === name || path === file),
    stat: (path) => Promise.resolve(stat(path)),
    readFile: (path) =>
      path === file
        ? Promise.resolve(content)
        : Promise.reject(new Error(`ENOENT ${path}`)),
    readdir: (path) =>
      Promise.resolve(
        path === name ? [{ name: 'SKILL.md', type: 'file' as const }] : [],
      ),
    realpath: (path) => Promise.resolve(path),
  };
}
