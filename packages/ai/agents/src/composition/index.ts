export {
  bindLocalTool,
  composeAgent,
  createToolServices,
} from './composition.module.js';
export type { AgentBindingsService } from './agent-bindings.service.js';
export type {
  ComposeInput,
  CompositionRefusal,
  CompositionResult,
} from './composition.types.js';
export type { WorkspaceToolService } from '../tools/workspace-tool.service.js';
export type { InvocationSettlementService } from '../tools/invocation-settlement.service.js';
export { turnWordingDigest } from './turn-wording.mapper.js';
export { LocalToolRefusal } from '../tools/invocation.errors.js';
export { withStatedBound } from '../tools/stated-bound.mapper.js';
export {
  cutPage,
  maxPageBytes,
  pagingNote,
} from '../tools/paged-text.rules.js';
export { offsetArgument } from '../tools/paged-text.schema.js';
export type {
  LocalOperation,
  LocalToolDescriptor,
} from '../tools/local.tool.js';
export type {
  EffectFact,
  InvocationContext,
  InvocationCustody,
  InvocationResult,
  LocalToolBinding,
  ObserveEffect,
} from '../tools/invocation.types.js';
export { MASTRA_TOOL_VERSION } from '../tools/workspace-tool.types.js';
export { WORKSPACE_TOOLS_CONFIG } from '../tools/pinned-workspace.rules.js';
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
} from '../tools/workspace-tool.types.js';
