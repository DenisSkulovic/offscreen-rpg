/** A change the workspace refuses; `code` is the refusal the tool reports. */
export class WorkspaceRefusal extends Error {
  constructor(
    readonly code:
      'workspace-closed' | 'too-many-files' | 'file-too-large' | 'unsupported',
  ) {
    super(code);
    this.name = 'WorkspaceRefusal';
  }
}
