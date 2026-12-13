# Runbooks

A runbook is the procedure a person follows when something breaks: rolling
back a bad deploy, rotating a leaked secret, recovering the database. Specs
describe what the system does. Runbooks describe what you do to it.

When you write one:

- Use numbered steps in the imperative. Whoever reads it is probably in a
  hurry, so leave out anything that isn't a step. Mark a step that destroys
  something with **⚠** and say what it destroys.
- Keep it current. A PR that changes a procedure (a new deploy flow, a
  renamed secret, a different provider) updates the runbook in the same PR.
  An out-of-date runbook gives wrong instructions at the worst moment.
- Drill it. The Verify section is a rehearsal you run on purpose while
  nothing is wrong. If a runbook has never been drilled, its Last drilled
  line says so.
- Link the spec for the system it works on and any postmortem that led to
  it. Leave out issue numbers, as specs do.

Name the file after the situation, like `rollback-bad-deploy.md` or
`rotate-oauth-secret.md`, start from [`_template.md`](_template.md), and add
it to the index below.

## Index

| Runbook | When |
|---|---|
| [provision-production](provision-production.md) | Production doesn't exist yet: first deploy, or rebuilding after the resource group is gone |
| [rollback-bad-deploy](rollback-bad-deploy.md) | A deploy passed its readiness probe, took traffic, and broke something |
