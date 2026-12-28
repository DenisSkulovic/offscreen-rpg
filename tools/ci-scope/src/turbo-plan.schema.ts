import { z } from 'zod';

const plannedTaskSchema = z.object({
  taskId: z.string(),
  task: z.string(),
  command: z.string(),
  hash: z.string(),
});
export type PlannedTask = z.infer<typeof plannedTaskSchema>;

/** The part that is read of what `turbo run --dry=json` prints. */
export const turboPlanSchema = z.object({ tasks: z.array(plannedTaskSchema) });
