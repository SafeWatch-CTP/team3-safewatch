// Voice note transcription limits: docs/specs/incidents/voice-transcription.md
// No @project/db import: safe to bundle for the browser, so the report form and
// the route check the same numbers rather than keeping two copies.

/** The three containers audio-recorder.ts can produce; see voice-report.md. */
export const ACCEPTED_AUDIO_TYPES = ["audio/webm", "audio/mp4"] as const;

/** 10 MB, roughly ten minutes of Opus: past anything a person holds a button for. */
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

export type AudioRejection =
  | { ok: true }
  | { ok: false; code: "UNSUPPORTED_MEDIA_TYPE"; message: string }
  | { ok: false; code: "PAYLOAD_TOO_LARGE"; message: string };

/** `audio/webm;codecs=opus` and `audio/webm` are one container, so drop parameters. */
export function baseAudioType(contentType: string): string {
  return contentType.split(";")[0]!.trim().toLowerCase();
}

/**
 * The gateway reads the container from the filename extension, so a blob the
 * browser sent with no name gets one here. Never renamed across containers:
 * voice-report.md keeps the recorder's chosen type with the blob.
 */
export function audioFileName(contentType: string): string {
  return baseAudioType(contentType) === "audio/mp4" ? "note.mp4" : "note.webm";
}

/** Type first, then size: a wrong container is wrong whatever it weighs. */
export function checkAudioUpload(file: { type: string; size: number }): AudioRejection {
  const type = baseAudioType(file.type);
  if (!ACCEPTED_AUDIO_TYPES.includes(type as (typeof ACCEPTED_AUDIO_TYPES)[number])) {
    return {
      ok: false,
      code: "UNSUPPORTED_MEDIA_TYPE",
      message: `audio must be one of ${ACCEPTED_AUDIO_TYPES.join(", ")}.`,
    };
  }
  if (file.size > MAX_AUDIO_BYTES) {
    return {
      ok: false,
      code: "PAYLOAD_TOO_LARGE",
      message: `audio must be at most ${MAX_AUDIO_BYTES / (1024 * 1024)} MB.`,
    };
  }
  return { ok: true };
}