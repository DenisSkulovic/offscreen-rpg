import type { Executor } from '@offscreen/db';
import { builtinRootId } from '../builtins/builtin-identity.rules.js';
import type { CatalogueRepository } from './catalogue.repository.js';
import type { DefaultProfileResult } from './catalogue.types.js';
import {
  DEFAULT_BUILTIN_KEY,
  decideDefaultProfile,
} from './default-profile.rules.js';

/** The default selection: the active `novelist` head. */
export class DefaultProfileService {
  constructor(
    private readonly catalogue: Pick<CatalogueRepository, 'findBuiltinHead'>,
  ) {}

  /** Advisory: selecting the returned pin authorizes again. */
  async find(db: Executor): Promise<DefaultProfileResult> {
    const row = await this.catalogue.findBuiltinHead(
      db,
      builtinRootId(DEFAULT_BUILTIN_KEY),
      DEFAULT_BUILTIN_KEY,
    );
    return decideDefaultProfile(row);
  }
}
