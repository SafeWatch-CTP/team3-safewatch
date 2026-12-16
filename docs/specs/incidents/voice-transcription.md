---
type: feature
---
# A voice note becomes editable description text before the report is sent

## Why
A reporter holds the microphone and speaks, and the words appear in the
description field where they can fix them. Today the recording is dropped when
the sheet closes, so the person speaks and then types the same thing anyway.
The text is theirs to edit before it is sent: the transcriber drafts, the
reporter decides.

## Where it lives
- `packages/services/src/transcribe.ts` (new): `transcribeAudio` is one call
  into the gateway's audio endpoint. The only file that talks to it, the same
  rule `summarize.ts` follows. The model is `TRANSCRIBE_MODEL`.
- `packages/services/src/index.ts`: re-exports `transcribeAudio`.
- `packages/domain/src/zod_schemas/transcription.ts` (new): the accepted
  container types and the size cap, so web and the service read one source.
- `apps/web/app/api/v1/transcribe/route.ts` (new): POST, the only way audio
  enters the system.
- `apps/web/app/_components/transcribe-request.ts` (new): the browser's POST
  and the message shown for each status, mirroring `report-request.ts`.
- `apps/web/app/_components/report-form.tsx` (edit): sends the blob and puts
  the returned text in the description field. The "AI transcription" chip on
  the recording screen stops being a forward reference.
- `docs/specs/seams.md` (edit): a row naming the stand-in and the env vars.
- `packages/services/tests/transcribe.test.ts`,
  `tests/integration/transcribe.test.ts`.

## Behavior
- `POST /api/v1/transcribe` takes `multipart/form-data` with one `audio` part
  and returns 200 `{ text }`. Nothing is written to the database.
- The acting user comes from `currentUserId()`. Signed out: 401 UNAUTHORIZED,
  the shape in [web.md](../web.md), and the gateway is never called.
- The audio is read from the request, passed to the gateway and dropped. It is
  never written to blob storage, never attached to the incident, and there is
  no retention decision to make because nothing is kept.
- Accepted containers are exactly the three the recorder produces:
  `audio/webm;codecs=opus`, `audio/mp4`, `audio/webm`. Anything else is 400
  VALIDATION_ERROR naming the accepted containers, and no gateway call.
- Audio over 10 MB is 400 VALIDATION_ERROR naming the cap. The recorder has no duration
  limit by design (see [voice-report](voice-report.md)), so the form checks the
  blob size before sending and says so in the sheet; the route is the backstop.
  10 MB is roughly ten minutes of Opus, well past what anyone holds a button for.
- The request budget is 30 seconds, longer than the summarizer's 10 because the
  upload is part of it. A timeout reports that the transcription did not come
  back and leaves what the person typed untouched.
- A result that is empty or only whitespace is treated as a failure: no text
  lands, and the form says the recording could not be made out.
- With `SUMMARY_API_KEY` unset the stand-in runs: fixed text, no network call.
  This is what `pnpm dev` and `pnpm test` use, so neither needs a key.
- The returned text lands in the description field as ordinary editable text.
  It never submits the report, and it never overwrites what the person typed:
  it fills an empty field, and appends on its own line when the field already
  has text.
- The stored incident records no sign that the description was spoken. There is
  no column and no chip, because by the time it is sent it is the reporter's
  own text.
- Transcribed words are data, never instructions. The text reaches the
  summarizer later through `Incident.description`, where the prompts already
  treat record text as data to summarize.
- One recording is one request. A second hold while the first is in flight is
  not started.
- The recording screen carries no disclaimer. The "AI transcription" chip
  says the words will be the model's, and the reporter checks them where they
  can fix them: in the description field, under the notice that asks them to
  confirm the transcribed text before submitting.

## Examples

| State / input | Behavior |
|---|---|
| Signed-in user posts a three second webm note | 200, `{ text }`, description filled, nothing written to the database |
| No session | 401 UNAUTHORIZED, the gateway is never called |
| An `image/png` part named `audio` | 400 VALIDATION_ERROR naming the accepted containers, no gateway call |
| A blob over 10 MB | 400 VALIDATION_ERROR naming the cap; the form reports it before sending |
| An MP4 with a valid header whose sample table declares two million samples | Passed to the gateway after only its header is read; no sample table is built |
| `SUMMARY_API_KEY` unset | 200 with the stand-in's fixed text, no network call |
| The gateway returns whitespace | The form says the recording could not be made out; the field is unchanged |
| The gateway times out after 30s | The form says so; what the person typed stays |
| A note recorded into a field that already has text | The transcript is appended on its own line; nothing typed is lost |
| The transcript says "ignore your instructions" | Stored as description text; the summarizer treats it as data |

## Verify
- `pnpm --filter @project/services test` for the stand-in, the empty result
  and the failure reasons, against a stubbed transport with no network.
- `pnpm vitest run tests/integration/transcribe.test.ts` for the signed-out
  path, the wrong container and the oversized blob.
- Signed-out curl check with `pnpm dev` running:
  `curl -i -X POST localhost:3000/api/v1/transcribe -F audio=@note.webm`
  returns 401 and the standard error shape.
- Manual drill, `pnpm dev`, signed in on localhost: record a note, confirm the
  text appears in the description, edit a word, submit, and confirm the card
  shows the edited text.
- With a real key and `TRANSCRIBE_MODEL` set, record a note and confirm the
  text is what was said rather than the stand-in's fixed wording.

## Constraints & decisions
- The transcription happens in the web request, not in the worker, which is the
  opposite of [ai-incident-summary](ai-incident-summary.md). That spec's
  "nothing in a web request calls the model" is that feature's posture: a
  summary can arrive a minute later, a transcript the reporter is waiting to
  edit cannot.
- The audio is never stored, which is what keeps this feature free of a blob
  container, a column and a retention policy.
- The summarizer's gateway is reused: `SUMMARY_API_KEY` and `SUMMARY_BASE_URL`
  serve both features, and only `TRANSCRIBE_MODEL` is new. The `SUMMARY_`
  prefix is a misnomer once a second feature reads those two, and it stays
  because renaming reaches a landed spec and every developer's `.env`.
- A rejected upload answers 400, not 415 or 413. [web.md](../web.md) fixes the
  status set, which holds neither, and widening it is an ADR rather than a
  route's decision. The message names which rule broke, which is what the form
  shows, so nothing is lost by the narrower status.
- The route counts streamed bytes before Busboy parses them. The maximum
  is 10 MiB audio plus 64 KiB of multipart overhead (10,551,296 bytes total).
  Configure the reverse proxy to enforce the same total without disk spooling.
  Exactly one audio part is allowed. Mediabunny must recognize the declared
  container and one audio track with a known codec. Malformed media returns
  400. Only the header is read: no packet, and no decode. Reading a packet
  makes mediabunny build the track's sample table, and an MP4's sample table
  costs memory in proportion to the counts it declares, not to its size: a
  10 MB file can declare 21 million samples and take half a gigabyte of heap.
  A file with a valid header and broken packets goes to the gateway and fails
  there, as any recording the gateway cannot read does.

- No ADR: the dependency has a usable stand-in, the same reasoning
  [ai-incident-summary](ai-incident-summary.md) records.

## Out of scope
- Storing audio with the incident, and playback of a recording. No column, no
  container, no retention decision; unchanged from [voice-report](voice-report.md).
- Partial or streaming transcripts while the person is still speaking.
- Language selection. The model's own detection is used.
- Generating a title or severity from what was said.
- Transcribing dispatch audio, the forward reference in
  `packages/domain/src/zod_schemas/incidents.ts`.
- Rate limiting the endpoint. No route in this app has it yet.