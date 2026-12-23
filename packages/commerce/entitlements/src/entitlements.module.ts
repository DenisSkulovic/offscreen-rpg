import { FeatureRepository } from './feature.repository.js';
import { FeatureService } from './feature.service.js';

export interface EntitlementServices {
  readonly features: FeatureService;
}

/** Creates the service. It holds no state: the database comes with each call. */
export function createEntitlementServices(): EntitlementServices {
  return { features: new FeatureService(new FeatureRepository()) };
}
