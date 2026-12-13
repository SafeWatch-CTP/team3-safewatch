# Postmortems

A postmortem is the full story of a fixed bug: what was reported, what the
system actually did, the root cause, and what changed so it stays fixed.

- It arrives in the PR that fixes the bug. The same PR corrects the spec the
  bug contradicted, or writes the spec the bug showed was missing.
- It's never edited after it lands. If you later understand the bug better,
  put that in the spec or in a new postmortem.
- It can cite issue numbers, PR links and dates. Specs can't, because they
  describe the present, but a postmortem is history.

Name it `YYYY-MM-DD-<slug>.md`, for example
`2026-11-17-deleted-migration-left-a-column-behind.md`, so the folder sorts by
date. Start from [`_template.md`](_template.md).

A typo or a one-line fix with nothing to learn from doesn't need one. Write a
postmortem when the next person to hit something similar would learn from it.
