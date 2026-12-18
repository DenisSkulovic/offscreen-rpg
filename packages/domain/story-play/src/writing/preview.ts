// The port the writer's step streams development previews to.
export interface PreviewTarget {
  readonly storyId: string;
  readonly attemptId: string;
  readonly stepId: string;
}

export interface PreviewPublisher {
  /**
   * The `publish` of one step's preview handoff. It never rejects; `false` (denied, check failed or
   * broker failed) turns that handoff off.
   */
  forStep(target: PreviewTarget): (text: string) => Promise<boolean>;
}
