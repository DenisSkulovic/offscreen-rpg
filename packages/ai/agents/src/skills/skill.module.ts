import { SkillRepository } from './skill.repository.js';
import { SkillService } from './skill.service.js';

/** Created once per process; each operation takes its database. */
export function createSkillService(): SkillService {
  return new SkillService(new SkillRepository());
}
