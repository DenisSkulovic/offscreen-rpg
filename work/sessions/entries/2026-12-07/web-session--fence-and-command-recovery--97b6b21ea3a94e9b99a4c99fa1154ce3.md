# Session fence and command recovery (WEB-SESSION-01)

2026-12-07. Branch `change/web-session-01` from local `main` `64049eaeb`.

- Built the corrected session, cache and recovery behavior; current record: [CHANGE](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--web-session-01/ISSUE.md).
- Carried the unmerged WEB-CRAFT-02 commit; its networking part was already in WEB-HTTP-01.
- Learned: removing an observed history query is safe only with a loop check (journal tests count requests). Running `prettier --write` on whole folders reformats files that are already unformatted on the base.
- Open: independent review, `main` join. Local `main` was one commit ahead of `origin/main` at the start.
