# Session isolation and native cache lifecycle

2026-12-07, Europe/Vilnius. Owner-pasted commission: provider-free investigation of session-incarnation, refusal and command recovery. Evidence only; no production edit, `main` join, G06 activation or acceptance.

**Observed:** the layout-owned scope is not re-keyed on soft navigation; the preferred page-boundary candidate loops on a persistent read refusal; native cancellation plus a scope signal can replace the ordering Gate; recovery-pointer read paths have defects.

**Decision state:** nothing agreed. Five decisions are listed in the report.

**Action:** branch `investigate/hor-session-isolation` from `c0cb52624`. [Report](../../../designs/open/first-story-experience/SESSION-ISOLATION-INVESTIGATION.md). Cursor's `web-http-01` and `web-craft-02` overlap the proposed files and were not touched.

**Next handoff:** independent planner review, then owner decision and separate implementation authorization.
