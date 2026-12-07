-- Usage custody privileges that composed Usage + Story Play transactions need. `__ROLE__` is replaced
-- by the grantee. Used by the Usage native fixture and by local development only; the shipped role and
-- migration contract does not grant these to `game_runtime`.
GRANT UPDATE (created_at) ON usage_account TO __ROLE__;
GRANT SELECT ON usage_account, usage_admin_action, usage_attempt, usage_lane, usage_observation, usage_operation, usage_policy_revision TO __ROLE__;
GRANT INSERT ON usage_operation, usage_attempt, usage_observation TO __ROLE__;
GRANT UPDATE (closed_to_new_at, close_reason, close_digest, run_binding_version, run_namespace, run_workflow_id, run_id, run_bound_at) ON usage_operation TO __ROLE__;
GRANT UPDATE (state, effect_issuer, billing_namespace, provider_effect_id, actual_usd, final_observation_id, release_observation_id, finalized_at, permit_expires_at, dispatch_committed_at) ON usage_attempt TO __ROLE__;
