import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
vi.mock("../../packages/auth/src/auth", () => ({ auth: authMock }));

// The domain package also exports location queries; keep Upstash out of it.
vi.mock("../../packages/redis/src/index.ts", () => ({
  updateUserLocation: vi.fn(),
  getUserLocation: vi.fn(),
  getIncidentIdsInRadius: vi.fn(async () => []),
}));

// POST /api/v1/transcribe: docs/specs/incidents/voice-transcription.md
describe("voice note transcription route", () => {
  let POST: any;

  const note = (type = "audio/webm", bytes = 32) =>
    new File([new Uint8Array(bytes)], "note.webm", { type });

  const call = (file: File | null, field = "audio") => {
    const form = new FormData();
    if (file) form.append(field, file);
    return POST(new Request("http://localhost/api/v1/transcribe", { headers: { Origin: "http://localhost:3000" }, method: "POST", body: form }));
  };

  const signedInAs = (id: string) => authMock.mockResolvedValue({ user: { phoneNumber: "+15550000001", id } });

  beforeAll(async () => {
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    // No key: the stand-in runs, so this suite never touches a network.
    delete process.env.SUMMARY_API_KEY;
    ({ POST } = await import("../../apps/web/app/api/v1/transcribe/route"));
  });

  beforeEach(() => {
    authMock.mockReset();
    signedInAs("alice");
  });

  it("returns the stand-in transcript for a signed-in caller", async () => {
    const response = await call(note());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: expect.stringContaining("Voice note recorded") });
  });

  it("refuses a signed-out caller", async () => {
    authMock.mockResolvedValue(null);
    const response = await call(note());
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("UNAUTHORIZED");
  });

  it("rejects a container the recorder never produces", async () => {
    const response = await call(new File([new Uint8Array(8)], "x.png", { type: "image/png" }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("audio/webm");
  });

  it("rejects audio over the cap", async () => {
    const response = await call(note("audio/webm", 10 * 1024 * 1024 + 1));
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("10 MB");
  });

  it("accepts the codecs parameter the recorder attaches", async () => {
    const response = await call(note("audio/webm;codecs=opus"));
    expect(response.status).toBe(200);
  });

  it("rejects a request with no audio part", async () => {
    const response = await call(null);
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("audio is required");
  });
});