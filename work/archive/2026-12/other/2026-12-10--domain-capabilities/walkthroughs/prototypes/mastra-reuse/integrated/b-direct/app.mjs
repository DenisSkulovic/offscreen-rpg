// B. Direct AI SDK: generateText's own tool loop plus plain tool functions over product mounts. No Offscreen
// agent packages. The file-tool semantics below are what B writes itself (Mastra provides them natively in A).
import { generateText, tool, stepCountIs } from 'ai';
import { z } from 'zod';
import { mounts } from '../shared/product.mjs';

function fileTools(m, names, journal) {
  const seen = new Map(); // path -> stamp at last read (read-before-write + staleness)
  const at = (path) => {
    const [, mount, ...rest] = String(path).split('/');
    if (!names.includes(mount) || rest.some((s) => s === '..' || s === '.'))
      throw new Error(`Permission denied: ${path} is outside the workspace`);
    return {
      mount: m[mount],
      rel: rest.join('/'),
      path: `/${mount}/${rest.join('/')}`,
    };
  };
  const get = ({ mount, rel }) => mount.files().find((f) => f.path === rel);
  const guarded =
    (name, fn) =>
    async (input, { toolCallId }) => {
      // effect journal at the tool boundary
      const r = journal.before(name, toolCallId);
      if (r) return r.replay;
      const out = await fn(input).catch((e) => e.message);
      journal.after(name, toolCallId, out);
      return out;
    };
  const def = (name, description, shape, fn) =>
    tool({
      description,
      inputSchema: z.strictObject(shape),
      execute: guarded(name, fn),
    });
  const tools = {
    list_files: def(
      'list_files',
      'List files under a path.',
      { path: z.string(), maxDepth: z.number().optional() },
      async ({ path }) => {
        const roots = path === '/' ? names : [at(path).path.split('/')[1]];
        return roots
          .flatMap((n) => m[n].files().map((f) => `/${n}/${f.path}`))
          .filter((p) => path === '/' || p.startsWith(at(path).path))
          .join('\n');
      },
    ),
    read_file: def(
      'read_file',
      'Read a file; offset is 1-based line, limit lines.',
      {
        path: z.string(),
        offset: z.number().optional(),
        limit: z.number().optional(),
      },
      async ({ path, offset = 1, limit }) => {
        const loc = at(path),
          f = get(loc);
        if (!f) return `File not found: ${path}`;
        seen.set(loc.path, f.stamp);
        const lines = f.bytes.split('\n'),
          end = limit ? offset - 1 + limit : lines.length;
        return (
          `${loc.path} (lines ${offset}-${Math.min(end, lines.length)} of ${lines.length})\n` +
          lines
            .slice(offset - 1, end)
            .map((l, i) => `${offset + i}→${l}`)
            .join('\n')
        );
      },
    ),
    grep: def(
      'grep',
      'Search file contents with a regular expression.',
      { path: z.string(), pattern: z.string() },
      async ({ path, pattern }) => {
        const re = new RegExp(pattern),
          root = at(path),
          hits = [];
        for (const f of root.mount.files())
          if (!root.rel || f.path.startsWith(root.rel))
            f.bytes
              .split('\n')
              .forEach(
                (l, i) =>
                  re.test(l) &&
                  hits.push(
                    `/${root.path.split('/')[1]}/${f.path}:${i + 1}: ${l}`,
                  ),
              );
        return `${hits.length} matches\n${hits.slice(0, 50).join('\n')}`;
      },
    ),
  };
  if (!names.includes('workbench')) return tools;
  const write = (loc, bytes, opts) => {
    if (!loc.mount.write)
      throw new Error(`Permission denied: ${loc.path} is read-only`);
    return loc.mount.write(loc.rel, bytes, opts);
  };
  tools.write_file = def(
    'write_file',
    'Create or overwrite a file.',
    {
      path: z.string(),
      content: z.string(),
      overwrite: z.boolean().optional(),
    },
    async ({ path, content, overwrite = true }) => {
      const loc = at(path);
      write(loc, content, { createOnly: !overwrite });
      return `Wrote ${content.length} bytes to ${loc.path}`;
    },
  );
  tools.edit_file = def(
    'edit_file',
    'Replace an exact unique string; read the file first.',
    {
      path: z.string(),
      old_string: z.string(),
      new_string: z.string(),
      replace_all: z.boolean().optional(),
    },
    async ({ path, old_string, new_string, replace_all }) => {
      const loc = at(path),
        f = get(loc);
      if (!f) return `File not found: ${path}`;
      if (!seen.has(loc.path))
        return `File ${loc.path} has not been read. Read it before editing.`;
      if (seen.get(loc.path) !== f.stamp)
        return `File ${loc.path} was modified since last read. Re-read it.`;
      const count = f.bytes.split(old_string).length - 1;
      if (count === 0) return `Text not found in ${loc.path}`;
      if (count > 1 && !replace_all)
        return `The text appears ${count} times. Add context or use replace_all.`;
      seen.delete(loc.path);
      write(
        loc,
        replace_all
          ? f.bytes.replaceAll(old_string, new_string)
          : f.bytes.replace(old_string, new_string),
        { expectedStamp: f.stamp },
      );
      return `Replaced ${replace_all ? count : 1} occurrence in ${loc.path}`;
    },
  );
  tools.skill = def(
    'skill',
    'Load a writing skill by name.',
    { name: z.string() },
    async ({ name }) =>
      m.skills.files().find((f) => f.path === `${name}/SKILL.md`)?.bytes ??
      `No skill ${name}`,
  );
  return tools;
}

export async function run({ db, mission, model, journal, instructions }) {
  const m = mounts(db, mission);
  const research = tool({
    description: 'Ask the read-only researcher a question.',
    inputSchema: z.strictObject({ question: z.string() }),
    execute: async ({ question }) =>
      (
        await generateText({
          model,
          maxRetries: 0,
          stopWhen: stepCountIs(6),
          prompt: question,
          system:
            'RESEARCHER: answer from the reference shelf only; return a compact report.',
          tools: fileTools(m, ['story', 'reference'], journal),
        })
      ).text,
  });
  const skills = `Skills available (load with the skill tool): ${m.skills
    .files()
    .map((f) => f.path.split('/')[0])
    .join(', ')}`;
  const r = await generateText({
    model,
    maxRetries: 0,
    stopWhen: stepCountIs(20),
    system: `${instructions}\n\n${skills}`,
    prompt: 'Continue the story: the tide scene. USER_MESSAGE_SENTINEL',
    tools: {
      ...fileTools(m, ['story', 'reference', 'skills', 'workbench'], journal),
      research,
    },
  });
  return r.text;
}
