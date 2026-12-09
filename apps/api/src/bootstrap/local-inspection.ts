import type { LocalInspectionRegistration } from '../app.module.js';
import { DevStoriesModule } from '../modules/dev-stories/dev-stories.module.js';
import type { DevOperations } from '../modules/dev-stories/dev-stories.providers.js';

/** Adds the inspection routes in the `development-poc` deployment, and nowhere else. */
export function createLocalInspection(
  /** Replaced only by tests. */
  operations?: Partial<DevOperations>,
): LocalInspectionRegistration {
  return ({ auth, database, story }) => {
    const inspection = story?.inspection;
    if (inspection?.OFFSCREEN_DEPLOYMENT !== 'development-poc') {
      return undefined;
    }
    return DevStoriesModule.register({
      auth,
      database,
      dependencies: {
        inspection,
        subscriber: story?.subscriber,
        previewSubscriber: story?.previewSubscriber,
      },
      operations,
    });
  };
}
