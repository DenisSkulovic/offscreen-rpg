import type { Actor } from '@offscreen/document-collections';
import { z } from 'zod';
import { offscreenDeploymentSchema } from '../deployment.js';

/**
 * Development inspection configuration (DWB §4, OD-W6-3), validated identically by
 * the API and the Worker composition roots. Unset enables nothing, and a set
 * `DEV_INSPECTORS` under any other deployment refuses to boot.
 */
export const inspectionConfigSchema = z
  .object({
    OFFSCREEN_DEPLOYMENT: offscreenDeploymentSchema,
    /** Comma-separated AuthN user ids: opaque text, compared exactly. */
    DEV_INSPECTORS: z
      .string()
      .transform((value) => value.split(',').map((id) => id.trim()))
      .pipe(z.array(z.string().min(1).max(256)))
      .optional(),
  })
  .superRefine((cfg, ctx) => {
    if (
      cfg.DEV_INSPECTORS !== undefined &&
      cfg.OFFSCREEN_DEPLOYMENT !== 'development-poc'
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['DEV_INSPECTORS'],
        message: 'DEV_INSPECTORS requires OFFSCREEN_DEPLOYMENT=development-poc',
      });
    }
  });

export type InspectionConfig = z.output<typeof inspectionConfigSchema>;

const isInspector = (cfg: InspectionConfig, actor: Actor): boolean =>
  cfg.OFFSCREEN_DEPLOYMENT === 'development-poc' &&
  (cfg.DEV_INSPECTORS?.includes(actor.userId) ?? false);

/** Whether the actor may launch with a held opening. */
export const holdPermitted = (cfg: InspectionConfig, actor: Actor): boolean =>
  isInspector(cfg, actor);

/**
 * What the deployment and allowlist offer the actor. It discloses nothing about
 * any story: inspecting one also needs `requireInspector`.
 */
export const devCapabilities = (
  cfg: InspectionConfig,
  actor: Actor,
): { inspect: boolean; hold: boolean } => ({
  inspect: isInspector(cfg, actor),
  hold: holdPermitted(cfg, actor),
});
