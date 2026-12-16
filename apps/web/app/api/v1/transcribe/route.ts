/**
 * VOICE NOTE TRANSCRIPTION
 * Endpoint: /api/v1/transcribe
 *
 * POST multipart/form-data with one `audio` part → 200 { text }.
 *  - 400 the part is missing, the wrong container, or over the size cap
 *  - 400 the gateway heard nothing in it
 *  - 401 no session | 500 the gateway failed
 *
 * Nothing is written to the database and the audio is never stored: it is read
 * from the request, passed to the gateway, and dropped.
 * Spec: docs/specs/incidents/voice-transcription.md
 */
import { trustedWrite, forbiddenOrigin } from "../../origin";
import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import { readAudio } from "./upload";
import { transcribeAudio } from "@project/services";

export const dynamic = "force-dynamic";

const errorResponse = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });

export async function POST(request: Request) {
  try {
    // Identity first: a signed-out caller never reaches the gateway.
    await currentUserId();
    if (!trustedWrite(request)) return forbiddenOrigin();

    const audio = await readAudio(request);
    if (typeof audio === "string") return errorResponse(400, "VALIDATION_ERROR", audio);
    const result = await transcribeAudio(audio);

    if (!result.ok) {
      if (result.reason === "empty") {
        return errorResponse(400, "VALIDATION_ERROR", "The recording couldn't be made out. Try again, or type the description.");
      }
      // auth, rate_limited and transient are all our problem, not the caller's.
      console.error("transcribe-error", result.reason);
      return errorResponse(500, "INTERNAL_ERROR", "Something went wrong.");
    }

    return Response.json({ text: result.text });
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return errorResponse(401, "UNAUTHORIZED", "Authentication is required.");
    }
    console.error("transcribe-error", error);
    return errorResponse(500, "INTERNAL_ERROR", "Something went wrong.");
  }
}