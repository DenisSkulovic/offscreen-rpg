/** What a person checks in a new migration, and whether its SQL raises the question. */
interface ManualChecklist {
  readonly lockingTableRewrite: boolean;
  readonly existingData: boolean;
  readonly compatibility: boolean;
  readonly recovery: boolean;
  readonly transactionCompatibility: boolean;
  readonly expectedVerification: boolean;
}

export interface NewMigrationReview {
  readonly idx: number;
  readonly tag: string;
  readonly sqlSha256: string;
  readonly hintCategories: readonly string[];
  readonly manualChecklist: ManualChecklist;
  readonly lexicalRiskNote: string;
}

export const LEXICAL_HEURISTIC_NOTICE =
  'Lexical hints are heuristic only: they may match comments and miss dynamic SQL. Absence of hints does not classify a migration as safe.';

const LEXICAL_HINT_RULES = [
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

export function collectLexicalHintCategories(sqlText: string): string[] {
  return LEXICAL_HINT_RULES.filter(({ pattern }) => pattern.test(sqlText)).map(
    ({ category }) => category,
  );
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

export function buildManualChecklist(
  hintCategories: readonly string[],
): ManualChecklist {
  const hints = new Set(hintCategories);
  const raised = (triggers: readonly string[]) =>
    triggers.some((hint) => hints.has(hint));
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

export function reviewNewMigrationSql(
  sqlText: string,
  idx: number,
  tag: string,
  sqlSha256: string,
): NewMigrationReview {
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
