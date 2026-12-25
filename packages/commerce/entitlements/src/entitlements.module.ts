import { FeatureRepository } from './feature.repository.js';
import { FeatureService } from './feature.service.js';

export interface EntitlementServices {
  readonly features: FeatureService;
}

export function createEntitlementServices(): EntitlementServices {
  return { features: new FeatureService(new FeatureRepository()) };
}
