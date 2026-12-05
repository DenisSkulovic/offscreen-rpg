# WVW-06 | Proof

All NOT RUN at planning.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | agents `build`, `typecheck`, `test`; models `test`, `test:agent-turn` (offline, no network namespace); module-graph shows no new violation; repo grep finds no `load_skill_v1` or `select_tool_group_v1` outside history; the T04 terminal-submission cases pass |
| Native rerun | Group acceptance | models `test:agent-durable` (AGF-06 D-gates) with a local Temporal CLI; acceptance lead |
