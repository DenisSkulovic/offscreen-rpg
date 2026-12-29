import { GitClient } from './git.client.ts';
import { ScopeService } from './scope.service.ts';
import { TurboClient } from './turbo.client.ts';

export function createScopeService(): ScopeService {
  return new ScopeService(new TurboClient(), new GitClient());
}
