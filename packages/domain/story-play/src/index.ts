// The root entry. Until SPR-05 it exports the legacy root's names.
export {
  readArchiveDocument,
  readArchiveDocuments,
  readDocumentHistory,
} from './legacy/reads/archive.js';
export { verifyPreparedRelease } from './legacy/publication/verify-prepared.js';
export { publishPreparedOpening } from './legacy/publication/prepared-opening.js';
export { offscreenDeploymentSchema } from './legacy/deployment.js';
export type { OffscreenDeployment } from './legacy/deployment.js';
