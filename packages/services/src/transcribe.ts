// Voice note transcription. The only file that talks to the gateway's audio
// endpoint: the web route calls transcribeAudio, never the provider SDK.
// With SUMMARY_API_KEY unset, the stand-in runs instead - see docs/specs/seams.md
// Behavior: docs/specs/incidents/voice-transcription.md
import OpenAI from "openai";

// The gateway is the summarizer's: one endpoint serves both features, so the key
// and the base URL keep their SUMMARY_ names. Only the model is this feature's own.
const API_KEY_ENV = "SUMMARY_API_KEY";
const BASE_URL_ENV = "SUMMARY_BASE_URL";
const TRANSCRIBE_MODEL_ENV = "TRANSCRIBE_MODEL";

const REQUEST_TIMEOUT_MS = 30_000;

// What the stand-in returns, so dev and tests run with no key and no network.
export const STAND_IN_TRANSCRIPT = "Voice note recorded. Transcription is not configured on this server.";

export type TranscribeFailureReason = "auth" | "rate_limited" | "transient" | "empty";

export type TranscribeResult = { ok: true; text: string } | { ok: false; reason: TranscribeFailureReason };

type GatewayConfig = { apiKey: string; baseURL: string; model: string };

// Reads the 3 env vars. Null means no key, so the caller runs the stand-in.
// A key with no endpoint or model is a setup mistake, so that throws instead.
function readGatewayConfig(): GatewayConfig | null {
    const apiKey = process.env[API_KEY_ENV];
    const baseURL = process.env[BASE_URL_ENV];
    const model = process.env[TRANSCRIBE_MODEL_ENV];

    if (!apiKey) return null;
    if (!baseURL || !model) {
        throw new Error(`${BASE_URL_ENV} and ${TRANSCRIBE_MODEL_ENV} must be set when ${API_KEY_ENV} is.`);
    }
    return { apiKey, baseURL, model };
}
/**
 * One call into the gateway's audio endpoint. The file carries its own name and
 * content type, which is how the gateway knows the container; nothing renames it.
 * No length cap: a transcript is the reporter's own words, returned whole.
 */
export async function transcribeAudio(file: File): Promise<TranscribeResult> {
    const config = readGatewayConfig();

    // No key: the stand-in, so the form still works in dev without credentials.
    if (!config) return { ok: true, text: STAND_IN_TRANSCRIPT };

    const client = new OpenAI({
        apiKey: config.apiKey,
        baseURL: config.baseURL,
        timeout: REQUEST_TIMEOUT_MS,
        maxRetries: 0,
    });

    let response;
    try {
        response = await client.audio.transcriptions.create({
            model: config.model,
            file,
        });
    } catch (err) {
        // The SDK puts the HTTP status on the error; a timeout has none.
        const status = (err as { status?: number } | null)?.status;
        if (status === 401 || status === 403) return { ok: false, reason: "auth"};
        if (status === 429) return { ok: false, reason: "rate_limited"};
        return { ok: false, reason: "transient" };
    }

    // A model that heard nothing returns an empty string, never an error
    const text = (response.text ?? "").trim();
    if (!text) return { ok: false, reason: "empty"};
    return { ok: true, text};
}
