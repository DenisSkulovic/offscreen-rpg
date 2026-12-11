// Application code (measured): the whole Mastra integration for a direct-AI-SDK writer. Native Workspace,
// LocalFilesystem mounts, createWorkspaceTools, skill discovery/tools and the skills catalog formatter; no Agent.
import { tool } from 'ai';
import {
  Workspace,
  LocalFilesystem,
  createWorkspaceTools,
  createSkillTools,
  WORKSPACE_TOOLS,
} from '@mastra/core/workspace';
import { formatSkillsCatalog } from '@mastra/core/processors';

const F = WORKSPACE_TOOLS.FILESYSTEM;
const toAiSdk = (t, workspace) =>
  tool({
    description: t.description,
    inputSchema: t.inputSchema,
    execute: (input, { toolCallId, abortSignal }) =>
      t.execute(input, { workspace, toolCallId, abortSignal }),
  });
export async function writerEnvironment(roots) {
  const workspace = new Workspace({
    id: 'writer',
    mounts: {
      '/story': new LocalFilesystem({ basePath: roots.story }), // editable draft
      '/reference': new LocalFilesystem({
        basePath: roots.reference,
        readOnly: true,
      }), // pinned collection
      '/scratch': new LocalFilesystem({ basePath: roots.scratch }), // private, never published
      '/skills': new LocalFilesystem({
        basePath: roots.skills,
        readOnly: true,
      }),
    },
    skills: ['/skills'],
    bm25: true,
    autoIndexPaths: ['/reference'],
    tools: {
      [F.READ_FILE]: { name: 'read_file' },
      [F.LIST_FILES]: { name: 'list_files' },
      [F.GREP]: { name: 'grep' },
      [F.WRITE_FILE]: { name: 'write_file' },
      [F.EDIT_FILE]: { name: 'edit_file', requireReadBeforeWrite: true },
      [F.DELETE]: { name: 'delete' },
      [F.APPLY_PATCH]: { name: 'apply_patch', enabled: true },
      [F.FILE_STAT]: { enabled: false },
      [F.MKDIR]: { enabled: false },
      [WORKSPACE_TOOLS.SEARCH.SEARCH]: { name: 'search' },
      [WORKSPACE_TOOLS.SEARCH.INDEX]: { enabled: false },
    },
  });
  await workspace.init();
  const mastraTools = {
    ...(await createWorkspaceTools(workspace)),
    ...createSkillTools(workspace.skills),
  };
  const tools = Object.fromEntries(
    Object.entries(mastraTools).map(([name, t]) => [
      name,
      toAiSdk(t, workspace),
    ]),
  );
  const skills = await workspace.skills.list();
  const system = [
    'You are the Storyteller. Edit the story under /story; private notes go in /scratch; /reference is read-only.',
    workspace.getInstructions(),
    formatSkillsCatalog(
      skills.map((s) => ({
        name: s.name,
        description: s.description,
        location: `${s.path}/SKILL.md`,
        source: 'workspace',
      })),
    ),
  ].join('\n\n');
  return { workspace, tools, system };
}
