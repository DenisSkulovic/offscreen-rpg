/** The host's fresh look at the request's own session. */
export type SessionCheck =
  'current' | 'changed' | 'unauthenticated' | 'unavailable';

/** Built by the host from its verified session, never from request input. */
export type AdminCaller = Readonly<{
  actorId: string;
  recheckSession: () => Promise<SessionCheck>;
}>;

/** The API's refusal codes, so the host only has to pick the HTTP status. */
export type AdminRefusalCode =
  | 'invalid_request'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_available'
  | 'web_owner_changed'
  | 'unavailable'
  /** A change may or may not have been saved. */
  | 'outcome_unknown'
  | 'allowance_revision_mismatch'
  | 'allowance_command_conflict'
  | 'allowance_unavailable'
  | 'freeze_revision_mismatch'
  | 'freeze_command_conflict';

export type AdminRefusal = Readonly<{ ok: false; code: AdminRefusalCode }>;
export type AdminResult<T> = Readonly<{ ok: true; value: T }> | AdminRefusal;
