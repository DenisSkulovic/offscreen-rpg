# USG-D01 E2 | Native dispatch evidence and focused controls

- Observed main `899b78275cbf745d0d5aa93f65b93667e43a0765` and Wave VI `9315f567dda6dcb69a3e94ad8cfe024a230e561e`; W6-04 joined `64775a900`, G02 63/63 at E1 composition scope.
- Local collaborator executed corrected dispatch specimen once: exit 0, 16/16 race transactions, exact 3 slots, no SQL failures; late overrun 17:0, rollback and cleanup passed. [Receipt](../../../designs/open/usage/specimens/e2/receipts/2026-12-07-pg18-dispatch.json) (complete pasted JSON); original aborted receipt not recovered.
- Same-payer dispatch on a pre-existing reservation and sticky systemic refusal with spare capacity were not discriminated. ChatGPT proposes focused assertion additions and reordering; native rerun NOT RUN. No changes to SQL mechanism or product policy.
- Next: run strengthened small specimen once, preserve receipt, then converge policy activation/recovery and realistic composed capacity; no repeated million-row accounting experiment or Wave VI interruption. No ratification, construction or paid authority.
