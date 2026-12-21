export const MEDIA_TYPE = 'text/plain; charset=utf-8';

/** The manager the story's Library is edited as (Document Collections trusts it, DC-34). */
export const managerOf = (storyId: string, actorId: string) => ({
  scopeId: `story:${storyId}`,
  actorId,
});
