// A. Mastra-first: native Agent, Workspace tools, skills and delegation. Application code here is only the
// filesystem seam over product mounts and wiring.
import { Agent } from '@mastra/core/agent';
import { createTool } from '@mastra/core/tools';
import {
  Workspace,
  CompositeFilesystem,
  WORKSPACE_TOOLS,
} from '@mastra/core/workspace';
import { z } from 'zod';
import { mounts } from '../shared/product.mjs';

const F = WORKSPACE_TOOLS.FILESYSTEM;
const err = (code, msg) => Object.assign(new Error(msg), { code });
const rel = (p) => String(p).replace(/^\/+/, '').replace(/\/+$/, '');

/** WorkspaceFilesystem over one product mount: files() snapshot + optional write(path, bytes, opts). */
class MountFs {
  constructor(id, { files, write }) {
    Object.assign(this, {
      id,
      name: id,
      provider: 'offscreen-mount',
      readOnly: !write,
      files,
      put: write,
    });
  }
  #file(p) {
    return this.files().find((f) => f.path === rel(p));
  }
  async readFile(p) {
    const f = this.#file(p);
    if (!f) throw err('ENOENT', `ENOENT ${p}`);
    return f.bytes;
  }
  async writeFile(p, content, o = {}) {
    if (this.readOnly) throw err('EACCES', `Permission denied: read-only ${p}`);
    this.put(rel(p), String(content), { createOnly: o.overwrite === false });
  }
  async readdir(p) {
    const base = rel(p),
      out = new Map();
    for (const f of this.files()) {
      if (base && !f.path.startsWith(`${base}/`)) continue;
      const [name, ...rest] = (
        base ? f.path.slice(base.length + 1) : f.path
      ).split('/');
      out.set(name, {
        name,
        type: rest.length ? 'directory' : 'file',
        ...(rest.length ? {} : { size: f.bytes.length }),
      });
    }
    return [...out.values()];
  }
  async exists(p) {
    return (
      !rel(p) ||
      Boolean(this.#file(p)) ||
      this.files().some((f) => f.path.startsWith(`${rel(p)}/`))
    );
  }
  async stat(p) {
    const f = this.#file(p),
      t = new Date((f?.stamp ?? 0) * 1000);
    if (f)
      return {
        name: f.path.split('/').pop(),
        path: `/${f.path}`,
        type: 'file',
        size: f.bytes.length,
        createdAt: t,
        modifiedAt: t,
      };
    if (await this.exists(p))
      return {
        name: rel(p).split('/').pop() || '/',
        path: `/${rel(p)}`,
        type: 'directory',
        size: 0,
        createdAt: t,
        modifiedAt: t,
      };
    throw err('ENOENT', `ENOENT ${p}`);
  }
  async mkdir() {}
  async deleteFile(p) {
    throw err('EACCES', `Permission denied: delete ${p}`);
  }
  async rmdir(p) {
    throw err('EACCES', `Permission denied: rmdir ${p}`);
  }
  async appendFile(p) {
    throw err('EACCES', `Permission denied: append ${p}`);
  }
  async copyFile(p) {
    throw err('EACCES', `Permission denied: copy ${p}`);
  }
  async moveFile(p) {
    throw err('EACCES', `Permission denied: move ${p}`);
  }
  getInfo() {
    return {
      id: this.id,
      name: this.name,
      provider: this.provider,
      readOnly: this.readOnly,
    };
  }
}

const toolNames = (writable) => ({
  [F.READ_FILE]: { name: 'read_file' },
  [F.LIST_FILES]: { name: 'list_files' },
  [F.GREP]: { name: 'grep' },
  [F.WRITE_FILE]: { name: 'write_file', enabled: writable },
  [F.EDIT_FILE]: {
    name: 'edit_file',
    enabled: writable,
    requireReadBeforeWrite: true,
  },
  [F.DELETE]: { enabled: false },
  [F.FILE_STAT]: { enabled: false },
  [F.MKDIR]: { enabled: false },
});

export async function run({
  db,
  mission,
  model,
  journal,
  instructions,
  delegation = 'native',
}) {
  const m = mounts(db, mission);
  const workspace = (id, entries, writable, skills) =>
    new Workspace({
      id,
      filesystem: new CompositeFilesystem({
        mounts: Object.fromEntries(
          entries.map((name) => [`/${name}`, new MountFs(name, m[name])]),
        ),
      }),
      tools: toolNames(writable),
      ...(skills ? { skills: ['/skills'] } : {}),
    });
  const parentWs = workspace(
    'parent',
    ['story', 'reference', 'skills', 'workbench'],
    true,
    true,
  );
  const childWs = workspace('child', ['story', 'reference'], false, false);
  await Promise.all([parentWs.init(), childWs.init()]);

  const researcher = new Agent({
    id: 'researcher',
    name: 'researcher',
    description: 'Read-only research in the story and reference shelves.',
    instructions:
      'RESEARCHER: answer from the reference shelf only; return a compact report.',
    model,
    workspace: childWs,
    errorProcessorDefaults: false,
  });
  const research = createTool({
    id: 'research',
    description: 'Ask the read-only researcher a question.',
    inputSchema: z.strictObject({ question: z.string() }),
    execute: async ({ question }) =>
      (await researcher.generate(question, { maxSteps: 6, maxRetries: 0 }))
        .text,
  });

  const writer = new Agent({
    id: 'writer',
    name: 'writer',
    instructions,
    model,
    workspace: parentWs,
    errorProcessorDefaults: false,
    ...(delegation === 'native'
      ? { agents: { researcher } }
      : { tools: { research } }),
    hooks: {
      beforeToolCall: ({ toolName, context }) => {
        const r = journal.before(toolName, context?.toolCallId);
        return r ? { proceed: false, output: r.replay } : undefined;
      },
      afterToolCall: ({ toolName, context, output }) =>
        journal.after(toolName, context?.toolCallId, output),
    },
  });
  const result = await writer.generate(
    'Continue the story: the tide scene. USER_MESSAGE_SENTINEL',
    {
      maxSteps: 20,
      maxRetries: 0,
      // Native delegation defaults forward the parent transcript and accept model-supplied child instructions:
      // the host strips both (typed onDelegationStart override; '' leaves the child's own instructions alone).
      delegation: {
        messageFilter: () => [],
        onDelegationStart: () => ({
          proceed: true,
          modifiedInstructions: '',
          modifiedMaxSteps: 6,
        }),
      },
    },
  );
  if (result.error) throw result.error;
  return result.text;
}
