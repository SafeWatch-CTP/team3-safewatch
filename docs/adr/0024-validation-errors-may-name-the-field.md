# ADR-0024: A validation error may name the field it is about

## Status

Proposed

## Context

`docs/specs/web.md` fixes one error shape for every route:
`{ error: { code, message } }`. A `400 VALIDATION_ERROR` carries the message
of the first failing Zod issue and nothing else.

The contact form (`apps/web/app/contacts/contacts-form.tsx`) shows that
message above the fields. It cannot tell which field the message is about,
so it attaches the message to every field it might concern and marks none of
them invalid. A screen-reader user hears "Enter a 10-digit US phone number"
while on the first-name field, and no field is announced as invalid. WCAG
3.3.1 (Error Identification) asks for the item in error to be identified;
today the form can only say that something is wrong.

The server already knows the field: every Zod issue has a `path`, and its
first segment is the request-body key that failed. The shape just has no
place to put it.

## Decision

A `400 VALIDATION_ERROR` response may carry one more property, `field`: the
top-level request-body key of the issue its `message` describes.

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Enter a 10-digit US phone number.", "field": "phoneNumber" } }
```

- `field` is optional. A client must work without it, exactly as today.
- It is present only when the message is about a single top-level body key
  (`issue.path[0]` is a string). A failure on the body as a whole, a query
  parameter or a route parameter carries no `field`.
- It names the same issue as `message`: the first one. There is never a list.
- No other error code carries it. `code` and `message` are unchanged.
- Routes adopt it one at a time. The contact routes (`POST /api/v1/contacts`,
  `PUT /api/v1/contacts/:id`) are first, because the contact form is the
  client that needs it.

## Consequences

- The contact form can mark exactly the field in error (`aria-invalid`), tie
  the message to that field alone (`aria-describedby`), and move focus to it.
- Additive: a client that ignores `field` behaves as it does now, so routes
  and clients need not change together.
- Request-body key names become part of what a client may rely on. Renaming
  a body key was already a breaking change for the request; it is now also
  one for the error.
- Only the first issue is reported, as now. A form with two invalid fields
  learns about the second on the next submit.
- There is no shared error helper; each route builds its own response. The
  two contact routes share `issueField`
  (`apps/web/app/api/v1/contacts/validation-field.ts`), which picks the key
  and leaves out the route's own `id`. The next route to adopt `field` moves
  it somewhere both can import.

## Alternatives considered

- **Validate in the browser with the same Zod schema.** It would show every
  invalid field at once, before any request. Rejected for now:
  `packages/domain/src/zod_schemas/contacts.ts` imports `Relationship` from
  `@project/db`, whose entry point also exports the Prisma client, so the
  schema cannot be imported into a client component without a browser-safe
  copy of the enum and a test keeping the two in step. It also leaves any
  rejection only the server can make without a field. It can be added later,
  next to this decision.
- **A list of every issue (`fields: [{ field, message }]`).** More than any
  form uses: each shows one message at a time.
- **Matching message text in the client** ("phone" → `phoneNumber`). Breaks
  silently the first time a message is reworded.
- **RFC 9457 problem details.** Replaces the shape outright and every client
  with it, for one property.

## See also

- [`docs/specs/web.md`](../specs/web.md) — the error shape this extends.
- [`docs/specs/contact-management.md`](../specs/contact-management.md) — the
  first client.
- [ADR-0009](0009-domain-web-only.md) — why the schemas live in
  `packages/domain`.
