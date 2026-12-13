# @project/services

Adapters for every service outside the app's own code and database. The rest
of the codebase imports from `@project/services` and never from a provider's
SDK. Most adapters have a local stand-in, used until the environment variable
for the real service is set.

| Adapter | File | Set this for the real service | Without it |
|---|---|---|---|
| Blob and queue storage | `storage.ts`, `queue.ts` | `AZURE_STORAGE_CONNECTION_STRING` | Azurite, the local emulator `pnpm dev` starts |
| Live events (Postgres `LISTEN`/`NOTIFY`) | `notify.ts` | `DATABASE_URL`, shared with `@project/db` | The local database |
| Nearby police and fire facilities | `openstreetmap.ts` | `SAFETY_FACILITIES_OVERPASS_URL` | A fictional NYC sample fixture (ADR 0015) |
| Address lookup | `geocode.ts` | `GEOCODER_PHOTON_URL` | A bundled NYC fixture (ADR 0016) |
| Web Push | `web-push.ts` | `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_SUBJECT` | Push is off (ADR 0017) |
| Email | `email.ts` | `SMTP_URL`, `EMAIL_FROM` | Email is off (ADR 0020) |
| AI summaries | `summarize.ts` | `SUMMARY_API_KEY`, `SUMMARY_BASE_URL`, `SUMMARY_MODEL` | A deterministic stand-in summary |
| Voice transcription | `transcribe.ts` | `SUMMARY_API_KEY`, `SUMMARY_BASE_URL`, `TRANSCRIBE_MODEL` | A stand-in line saying transcription isn't configured |

Everything is exported from `src/index.ts`. The queue, storage and live-event exports in detail:

### Queue (`src/queue.ts`)

| Export | What it does |
|---|---|
| `queueClient()` | Returns an Azure Queue client for the `jobs` queue |
| `enqueue(type, payload)` | Enqueues a generic job message |
| `enqueueSosTriggered(alertId)`, `SOS_TRIGGERED_JOB` | The one typed job: an SOS was triggered (`sos.triggered`) |
| `JobMessage` | Generic type: `{ type: string; [key: string]: unknown }` |
| `encodeJobMessage(msg)` | Encodes a `JobMessage` as base64 JSON for the wire |
| `decodeJobMessage(text)` | Decodes a base64 wire message back into a `JobMessage` |

### Storage (`src/storage.ts`)

| Export | What it does |
|---|---|
| `uploadAttachment(entityId, filename, contentType, data)` | Uploads a blob; returns the blob name |
| `downloadAttachment(blobName)` | Downloads a blob; returns `{ data, contentType }` or `null` |
| `storageAvailable()` | Checks whether blob storage is reachable |
| `safeBlobName(entityId, filename)` | Creates a safe, namespaced blob name from a user-supplied filename |
| `MAX_ATTACHMENT_BYTES` | The attachment size cap, 5 MB |

### Notify (`src/notify.ts`)

| Export | What it does |
|---|---|
| `stagePayload(entityId, type)` | Returns a JSON string for `pg_notify` with a current timestamp |
| `onStage(entityId, handler)` | Subscribes to live events via Postgres `LISTEN` on the `events` channel; returns an unsubscribe function |

## Dependencies

- `@project/log` for logging
- `@azure/storage-blob` and `@azure/storage-queue`, the Azure SDKs
- `pg` for `LISTEN` in `notify.ts`
- `web-push`, `nodemailer` and `openai` for push, email and the AI calls

`apps/web` and `apps/worker` import it.

## Adding an adapter

A new external service gets its own file in `src/` and a re-export in
`src/index.ts`. The file wraps the provider's SDK behind a small async
interface, so nothing else in the codebase imports that SDK.
