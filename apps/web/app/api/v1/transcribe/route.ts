import { trustedWrite, forbiddenOrigin } from "../../origin";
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
import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import { audioFileName, checkAudioUpload } from "@project/domain";
import { transcribeAudio } from "@project/services";

export const dynamic = "force-dynamic";

const errorResponse = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });

export async function POST(request: Request) {
  try {
    // Identity first: a signed-out caller never reaches the gateway.
    await currentUserId();
    if (!trustedWrite(request)) return forbiddenOrigin();

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return errorResponse(400, "VALIDATION_ERROR", "Request body must be multipart/form-data.");
    }

    const audio = form.get("audio");
    if (!(audio instanceof File)) {
      return errorResponse(400, "VALIDATION_ERROR", "audio is required.");
    }

    // Container, then size. The body is already buffered by formData(), so the
    // cap limits what reaches the gateway rather than what reaches this process.
    const check = checkAudioUpload(audio);
    if (!check.ok) return errorResponse(400, "VALIDATION_ERROR", check.message);

    // A browser blob arrives unnamed, and the gateway reads the container from
    // the extension, so it is named here. The type travels unchanged.
    const named = new File([audio], audioFileName(audio.type), { type: audio.type });

    const result = await transcribeAudio(named);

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