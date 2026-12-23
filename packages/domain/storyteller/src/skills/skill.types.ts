import type { SkillVersionTree, StorageBlobEntry } from '@mastra/core/storage';

export type SkillRefusal =
  | 'missing-skill-md'
  | 'unreadable-skill'
  | 'invalid-name'
  | 'invalid-description'
  | 'too-many-files'
  | 'bundle-too-large'
  | 'file-too-large'
  | 'invalid-path'
  | 'script-or-unsupported-file'
  | 'binary-file'
  | 'integrity-mismatch';

export interface PreparedSkill {
  name: string;
  /** SHA-256 of the canonical tree JSON: the version identity a mission captures. */
  digest: string;
  tree: SkillVersionTree;
  blobs: StorageBlobEntry[];
}

export type PrepareResult =
  | { status: 'prepared'; skill: PreparedSkill }
  | { status: 'refused'; code: SkillRefusal; path?: string };

export interface Refusal {
  code: SkillRefusal;
  path?: string;
}

export type PublishResult =
  | { status: 'refused'; code: SkillRefusal; path?: string }
  | {
      status: 'published';
      skillVersionId: string;
      name: string;
      version: number;
      digest: string;
      /** False when the identical version already existed. */
      created: boolean;
    };
