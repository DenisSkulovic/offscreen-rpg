export { composeAgent } from './compose.js';
export type {
  AgentBindings,
  ComposeInput,
  CompositionRefusal,
  CompositionResult,
  VersionedTool,
} from './compose.js';
export { bindLocalTool } from '../tools/local-tool.js';
export { LocalToolRefusal, settleInvocation } from '../tools/invocation.js';
export type {
  LocalOperation,
  LocalToolDescriptor,
} from '../tools/local-tool.js';
export type {
  EffectFact,
  InvocationContext,
  InvocationCustody,
  InvocationResult,
  LocalToolBinding,
  ObserveEffect,
} from '../tools/invocation.js';
export {
  workspaceToolBindings,
  skillToolBindings,
  MASTRA_TOOL_VERSION,
} from '../tools/workspace-tools.js';
export { WORKSPACE_TOOLS_CONFIG } from '../tools/mastra-provider.js';
// AGT-79: one module instance of Mastra's workspace for every domain filesystem.
export {
  FileExistsError,
  FileNotFoundError,
  IsDirectoryError,
  Workspace,
} from '@mastra/core/workspace';
export type {
  AnyWorkspace,
  FileEntry,
  FileStat,
  FilesystemInfo,
  SkillSource,
  WorkspaceFilesystem,
} from '@mastra/core/workspace';
export type {
  WorkspaceToolOptions,
  WorkspaceToolPolicy,
} from '../tools/workspace-tools.js';
