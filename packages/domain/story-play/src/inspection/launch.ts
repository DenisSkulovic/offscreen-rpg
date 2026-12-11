import type { LaunchDeps } from '../commands/launch.js';
import { holdPermitted, type InspectionConfig } from './config.js';
import { designateInTransaction, InspectionRefused } from './designation.js';

/**
 * The launch composition's inspection dependencies. Outside `development-poc` there are
 * none, so the launch's refusing defaults apply.
 */
export function inspectionLaunchDeps(
  cfg: InspectionConfig | undefined,
): Pick<LaunchDeps, 'designate' | 'holdPermitted'> {
  if (cfg?.OFFSCREEN_DEPLOYMENT !== 'development-poc') {
    return {};
  }
  return {
    holdPermitted: (_tx, actor) =>
      Promise.resolve(holdPermitted(cfg, actor)),
    // Returned, not thrown: the finance transaction would report a thrown code as
    // `transaction_failed`.
    designate: async (tx, actor, storyId) => {
      try {
        await designateInTransaction(tx, cfg, actor, storyId);
        return 'designated';
      } catch (error) {
        if (error instanceof InspectionRefused) {
          return error.code;
        }
        throw error;
      }
    },
  };
}
