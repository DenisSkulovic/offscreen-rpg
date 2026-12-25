import type { PreparedBody } from '../../texts/body.rules.js';

/** A change after validation: bodies hashed. A create's document id is allocated at commit. */
export type PreparedChange =
  | {
      readonly kind: 'create';
      readonly path: string;
      readonly title: string;
      readonly mediaType: string;
      readonly labels: readonly string[];
      readonly body: PreparedBody;
    }
  | {
      readonly kind: 'update';
      readonly documentId: string;
      readonly expectedVersionId: string;
      readonly path?: string | undefined;
      readonly title?: string | undefined;
      readonly mediaType?: string | undefined;
      readonly labels?: readonly string[] | undefined;
      readonly body?: PreparedBody | undefined;
    }
  | {
      readonly kind: 'remove';
      readonly documentId: string;
      readonly expectedVersionId: string;
    }
  | {
      readonly kind: 'restore';
      readonly documentId: string;
      readonly path?: string | undefined;
      readonly fromVersionId?: string | undefined;
    };

export interface PreparedBatch {
  readonly collectionId: string;
  readonly operationId: string;
  readonly baseEdition?: number;
  readonly title?: string;
  readonly changes: readonly PreparedChange[];
  /** Canonical, body-free description of the batch for the digest. */
  readonly digestInput: unknown;
}

export type PrepareResult =
  | { readonly kind: 'ok'; readonly batch: PreparedBatch }
  | { readonly kind: 'invalid_input'; readonly issues: readonly string[] };
