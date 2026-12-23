import type { PreparedBody } from '../../texts/body.rules.js';

/** A change after validation: bodies hashed. A create's document id is allocated at commit. */
export type PreparedChange =
  | {
      kind: 'create';
      path: string;
      title: string;
      mediaType: string;
      labels: string[];
      body: PreparedBody;
    }
  | {
      kind: 'update';
      documentId: string;
      expectedVersionId: string;
      path?: string | undefined;
      title?: string | undefined;
      mediaType?: string | undefined;
      labels?: string[] | undefined;
      body?: PreparedBody | undefined;
    }
  | { kind: 'remove'; documentId: string; expectedVersionId: string }
  | {
      kind: 'restore';
      documentId: string;
      path?: string | undefined;
      fromVersionId?: string | undefined;
    };

export interface PreparedBatch {
  collectionId: string;
  operationId: string;
  baseEdition?: number;
  title?: string;
  changes: PreparedChange[];
  /** Canonical, body-free description of the batch for the digest. */
  digestInput: unknown;
}

export type PrepareResult =
  | { readonly kind: 'ok'; readonly batch: PreparedBatch }
  | { readonly kind: 'invalid-input'; readonly issues: readonly string[] };
