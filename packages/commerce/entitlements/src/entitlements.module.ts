import { FeatureChangeService } from './feature-change.service.js';
import { FeatureReadService } from './feature-read.service.js';
import { FeatureRepository } from './feature.repository.js';

export interface EntitlementServices {
  readonly reads: FeatureReadService;
  readonly changes: FeatureChangeService;
}

/** Creates the services. They hold no state: the database comes with each call. */
export function createEntitlementServices(): EntitlementServices {
  const features = new FeatureRepository();
  return {
    reads: new FeatureReadService(features),
    changes: new FeatureChangeService(features),
  };
}
