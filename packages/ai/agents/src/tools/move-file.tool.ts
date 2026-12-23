// The `move_file` tool (AGT-58). Mastra's workspace has no move tool, so this one is built on the
// filesystem's `moveFile`; the MastraBoundTool settles it like the Mastra tools.
import type { WorkspaceFilesystem } from '@mastra/core/workspace';
import { z } from 'zod';
import type { MastraTool } from './mastra-tool.rules.js';

/** Mastra's workspace has no move tool (AGT-58): a thin one over the filesystem's `moveFile`, which overwrites nothing. */
export class MoveFileTool implements MastraTool {
  readonly description =
    'Move a file to a new path in the workspace. Refused if the destination already exists.';
  readonly inputSchema = z.strictObject({
    source: z.string().describe('The path of the file to move'),
    destination: z.string().describe('The path to move it to'),
  });

  async execute(input: unknown, context: unknown): Promise<string> {
    const { source, destination } = z
      .object({ source: z.string(), destination: z.string() })
      .parse(input);
    if (!this.hasWorkspaceFilesystem(context)) {
      throw new Error('move_file needs a workspace with a filesystem');
    }
    const { filesystem } = context.workspace;
    await filesystem.moveFile(source, destination, { overwrite: false });
    return `Moved ${source} to ${destination}`;
  }

  private hasWorkspaceFilesystem(
    context: unknown,
  ): context is { workspace: { filesystem: WorkspaceFilesystem } } {
    const workspace: unknown =
      typeof context === 'object' && context !== null
        ? Reflect.get(context, 'workspace')
        : undefined;
    const filesystem: unknown =
      typeof workspace === 'object' && workspace !== null
        ? Reflect.get(workspace, 'filesystem')
        : undefined;
    return (
      typeof filesystem === 'object' &&
      filesystem !== null &&
      typeof Reflect.get(filesystem, 'moveFile') === 'function'
    );
  }
}
