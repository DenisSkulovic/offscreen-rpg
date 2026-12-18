import { z } from 'zod';

/**
 * The one closed vocabulary of `OFFSCREEN_DEPLOYMENT`. Unset is allowed and enables
 * nothing: a deployment-gated feature names the exact value it requires.
 */
export const offscreenDeploymentSchema = z
  .enum(['development-poc', 'staging', 'production'])
  .optional();

export type OffscreenDeployment = z.infer<typeof offscreenDeploymentSchema>;
