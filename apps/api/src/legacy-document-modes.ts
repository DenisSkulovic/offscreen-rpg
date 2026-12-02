/** Refuse configured legacy document persistence before any resource allocation. */
export function refuseLegacyDocumentModes(
  env: NodeJS.ProcessEnv = process.env,
): void {
  const store = env['OFFSCREEN_DOCUMENT_STORE']?.trim();
  if (store) {
    throw new Error(
      `OFFSCREEN_DOCUMENT_STORE is retired (got ${JSON.stringify(store)}); use Document Versioning and Library instead`,
    );
  }
  const root = env['OFFSCREEN_DOCUMENT_ROOT']?.trim();
  if (root) {
    throw new Error(
      'OFFSCREEN_DOCUMENT_ROOT is retired; configure Document Versioning instead',
    );
  }
  const pinnedRules = env['OFFSCREEN_DEFAULT_RULE_ROOT_HASH']?.trim();
  if (pinnedRules) {
    throw new Error(
      'OFFSCREEN_DEFAULT_RULE_ROOT_HASH is retired; rule packages are prepared via @offscreen/content-packages',
    );
  }
  const ruleSource = env['OFFSCREEN_DEFAULT_RULE_SOURCE']?.trim();
  if (ruleSource) {
    throw new Error(
      'OFFSCREEN_DEFAULT_RULE_SOURCE is retired; rule packages are prepared via @offscreen/content-packages',
    );
  }
}