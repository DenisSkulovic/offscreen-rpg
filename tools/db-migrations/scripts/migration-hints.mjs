/**
 * @typedef {{
 *   lockingTableRewrite: boolean,
 *   existingData: boolean,
 *   compatibility: boolean,
 *   recovery: boolean,
 *   transactionCompatibility: boolean,
 *   expectedVerification: boolean,
 * }} ManualChecklist
 */

/**
 * @typedef {{
 *   idx: number,
 *   tag: string,
 *   sqlSha256: string,
 *   hintCategories: string[],
 *   manualChecklist: ManualChecklist,
 *   lexicalRiskNote: string,
 * }} NewMigrationReview
 */

export const LEXICAL_HEURISTIC_NOTICE =
  'Lexical hints are heuristic only: they may match comments and miss dynamic SQL. Absence of hints does not classify a migration as safe.';

/** @type {{ category: string, pattern: RegExp }[]} */
export const LEXICAL_HINT_RULES = [
  { category: 'DROP', pattern: /\bDROP\b/i },
  { category: 'TRUNCATE', pattern: /\bTRUNCATE\b/i },
  { category: 'ALTER TYPE', pattern: /\bALTER\s+TYPE\b/i },
  { category: 'SET NOT NULL', pattern: /\bSET\s+NOT\s+NULL\b/i },
  { category: 'CREATE INDEX', pattern: /\bCREATE\s+(?:UNIQUE\s+)?INDEX\b/i },
  { category: 'CONCURRENTLY', pattern: /\bCONCURRENTLY\b/i },
  { category: 'UPDATE', pattern: /\bUPDATE\b/i },
  { category: 'DELETE', pattern: /\bDELETE\b/i },
  { category: 'ALTER TABLE', pattern: /\bALTER\s+TABLE\b/i },
];

/**
 * @param {string} sqlText
 */
export function collectLexicalHintCategories(sqlText) {
  /** @type {string[]} */
  const found = [];
  for (const rule of LEXICAL_HINT_RULES) {
    if (rule.pattern.test(sqlText)) {
      found.push(rule.category);
    }
  }
  return found;
}

/** The hint categories that raise each manual checklist item. */
const CHECKLIST_TRIGGERS = {
  lockingTableRewrite: [
    'DROP',
    'TRUNCATE',
    'ALTER TYPE',
    'ALTER TABLE',
    'CREATE INDEX',
    'CONCURRENTLY',
  ],
  existingData: [
    'SET NOT NULL',
    'UPDATE',
    'DELETE',
    'ALTER TYPE',
    'ALTER TABLE',
  ],
  compatibility: [
    'DROP',
    'TRUNCATE',
    'ALTER TYPE',
    'ALTER TABLE',
    'SET NOT NULL',
  ],
  recovery: ['DROP', 'TRUNCATE', 'UPDATE', 'DELETE'],
  transactionCompatibility: [
    'DROP',
    'TRUNCATE',
    'CREATE INDEX',
    'CONCURRENTLY',
    'ALTER TABLE',
  ],
};

/**
 * @param {string[]} hintCategories
 * @returns {ManualChecklist}
 */
export function buildManualChecklist(hintCategories) {
  const hints = new Set(hintCategories);
  const raised = (triggers) => triggers.some((hint) => hints.has(hint));
  return {
    lockingTableRewrite: raised(CHECKLIST_TRIGGERS.lockingTableRewrite),
    existingData: raised(CHECKLIST_TRIGGERS.existingData),
    // No hint at all still needs a compatibility look: absence is not safety.
    compatibility:
      hintCategories.length === 0 || raised(CHECKLIST_TRIGGERS.compatibility),
    recovery: raised(CHECKLIST_TRIGGERS.recovery),
    transactionCompatibility: raised(
      CHECKLIST_TRIGGERS.transactionCompatibility,
    ),
    expectedVerification: true,
  };
}

/**
 * @param {string} sqlText
 * @param {number} idx
 * @param {string} tag
 * @param {string} sqlSha256
 * @returns {NewMigrationReview}
 */
export function reviewNewMigrationSql(sqlText, idx, tag, sqlSha256) {
  const hintCategories = collectLexicalHintCategories(sqlText);
  return {
    idx,
    tag,
    sqlSha256,
    hintCategories,
    manualChecklist: buildManualChecklist(hintCategories),
    lexicalRiskNote: LEXICAL_HEURISTIC_NOTICE,
  };
}
