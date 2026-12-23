import { z } from 'zod';

/**
 * The one closed vocabulary of `OFFSCREEN_DEPLOYMENT`. Unset is allowed and enables
 * nothing: a deployment-gated feature names the exact value it requires.
 */
export const offscreenDeploymentSchema = z
  .enum(['development-poc', 'staging', 'production'])
  .optional();

/**
 * Development inspection configuration, validated identically by the API and the Worker.
 * Unset enables nothing, and a set `DEV_INSPECTORS` under any other deployment refuses to boot.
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
