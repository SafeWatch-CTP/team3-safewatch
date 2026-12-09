import { describe, it, expect, vi, afterEach } from "vitest";
import { transcribeAudio, STAND_IN_TRANSCRIPT } from "../src/transcribe";

// Must be hoisted: vi.mock runs before top-level consts are initialized.
const { create, ctor } = vi.hoisted(() => ({ create: vi.fn(), ctor: vi.fn() }));

vi.mock("openai", () => ({
    default: class {
        audio = { transcriptions: { create } };
        constructor(options: unknown) {
            ctor(options);
        }
    },
}));

const note = () => new File([new Uint8Array([1, 2, 3])], "note.webm", { type: "audio/webm" });

function withGateway() {
    vi.stubEnv("SUMMARY_API_KEY", "test-key");
    vi.stubEnv("SUMMARY_BASE_URL", "https://gateway.example/v1");
    vi.stubEnv("TRANSCRIBE_MODEL", "transcribe");
}

afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
});

describe("transcribeAudio", () => {
    it("returns the stand-in and calls nothing when there is no key", async () => {
        vi.stubEnv("SUMMARY_API_KEY", "");
        const result = await transcribeAudio(note());
        expect(result).toEqual({ ok: true, text: STAND_IN_TRANSCRIPT });
        expect(create).not.toHaveBeenCalled();
    });

    it("throws when a key is set without a base URL or model", async () => {
        vi.stubEnv("SUMMARY_API_KEY", "test-key");
        vi.stubEnv("SUMMARY_BASE_URL", "");
        vi.stubEnv("TRANSCRIBE_MODEL", "");
        await expect(transcribeAudio(note())).rejects.toThrow("SUMMARY_BASE_URL");
    });

    it("returns the model's text, trimmed", async () => {
        withGateway();
        create.mockResolvedValue({ text: "  A tree branch is down on Lexington Avenue.  " });
        await expect(transcribeAudio(note())).resolves.toEqual({
            ok: true,
            text: "A tree branch is down on Lexington Avenue.",
        });
    });

    it("sends the file and the configured model, with retries off", async () => {
        withGateway();
        create.mockResolvedValue({ text: "ok" });
        const file = note();
        await transcribeAudio(file);
        expect(create).toHaveBeenCalledWith({ model: "transcribe", file });
        expect(ctor).toHaveBeenCalledWith(expect.objectContaining({ maxRetries: 0, timeout: 30_000 }));
    });

    it("treats a whitespace-only transcript as a failure", async () => {
        withGateway();
        create.mockResolvedValue({ text: "   " });
        await expect(transcribeAudio(note())).resolves.toEqual({ ok: false, reason: "empty" });
    });

    it.each([
        [401, "auth"],
        [403, "auth"],
        [429, "rate_limited"],
        [500, "transient"],
    ])("maps HTTP %i to %s", async (status, reason) => {
        withGateway();
        create.mockRejectedValue(Object.assign(new Error("boom"), { status }));
        await expect(transcribeAudio(note())).resolves.toEqual({ ok: false, reason });
    });

    it("maps a timeout with no status to transient", async () => {
        withGateway();
        create.mockRejectedValue(new Error("timed out"));
        await expect(transcribeAudio(note())).resolves.toEqual({ ok: false, reason: "transient" });
    });
});