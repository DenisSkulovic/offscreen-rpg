import type { LocalInspectionRegistration } from '../app.module.js';
import { DevStoriesModule } from '../modules/dev-stories/dev-stories.module.js';

/** Adds the inspection routes in the `development-poc` deployment, and nowhere else. */
export function createLocalInspection(): LocalInspectionRegistration {
  return ({ auth, story }) =>
    story?.dev && DevStoriesModule.register({ auth, dev: story.dev });
}
