// The browser's one call to POST /api/v1/transcribe. Kept out of the form so it
// can be unit tested with a stubbed fetch, like _components/report-request.ts.
// Behavior: docs/specs/incidents/voice-transcription.md
import { MAX_AUDIO_BYTES } from "@project/domain/src/zod_schemas/transcription";

export type TranscribeResponse = { ok: true; text: string } | { ok: false; message: string };

// The route's budget is 30s; the browser waits a little longer so a slow
// gateway reports the server's own words rather than a client timeout.
export const TRANSCRIBE_TIMEOUT_MS = 35_000;

export async function postVoiceNote(
  audio: Blob,
  timeoutMs = TRANSCRIBE_TIMEOUT_MS
): Promise<TranscribeResponse> {
  // Checked before sending so a long recording fails in the sheet rather than
  // after a 10 MB upload. The route stays the backstop.
  if (audio.size > MAX_AUDIO_BYTES) {
    return { ok: false, message: "That recording is too long to transcribe. Type the description instead." };
  }

  const form = new FormData();
  // The blob carries the recorder's chosen container; the name is for the
  // gateway, which reads the container from the extension.
  form.append("audio", audio, audio.type === "audio/mp4" ? "note.mp4" : "note.webm");

  let response: Response;
  try {
    response = await fetch("/api/v1/transcribe", {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return { ok: false, message: "The transcription took too long. Type what you said instead." };
    }
    return { ok: false, message: "Couldn't reach the server. Check your connection and try again." };
  }

  const body = await response.json().catch(() => null);
  if (response.ok && typeof body?.text === "string") {
    return { ok: true, text: body.text };
  }
  // Every status the route can answer carries a safe message; it never lets a
  // raw error through.
  return { ok: false, message: body?.error?.message ?? "Something went wrong. Try again." };
}