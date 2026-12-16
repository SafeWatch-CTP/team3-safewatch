import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
vi.mock("../../packages/auth/src/auth", () => ({ auth: authMock }));

// The domain package also exports location queries; keep Upstash out of it.
vi.mock("../../packages/redis/src/index.ts", () => ({
  updateUserLocation: vi.fn(),
  getUserLocation: vi.fn(),
  getIncidentIdsInRadius: vi.fn(async () => []),
}));

const { gateway } = vi.hoisted(() => ({
  gateway: vi.fn(async (_file: File) => ({ ok: true, text: "Voice note recorded" })),
}));
vi.mock("../../packages/services/src/transcribe", () => ({ transcribeAudio: gateway }));

// The MP4 fixture with its stsz box swapped for an stz2 box that declares
// `count` 4-bit sample sizes, all zero; the boxes above it are resized to fit.
// The header stays valid. Building its sample table costs memory in
// proportion to `count`, not to the file's size.
function sampleTableBomb(count: number): Uint8Array<ArrayBuffer> {
  const fixture = readFileSync(new URL("../fixtures/silence.mp4", import.meta.url));
  const parents = new Set(["moov", "trak", "mdia", "minf", "stbl"]);
  const rewrite = (start: number, end: number): Buffer[] => {
    const boxes: Buffer[] = [];
    for (let at = start; at < end; ) {
      const size = fixture.readUInt32BE(at);
      const type = fixture.toString("latin1", at + 4, at + 8);
      let box = Buffer.from(fixture.subarray(at, at + size));
      if (type === "stsz") {
        box = Buffer.alloc(20 + Math.ceil(count / 2));
        box.write("stz2", 4, "latin1");
        box.writeUInt8(4, 15); // field size in bits, after version, flags and 3 reserved bytes
        box.writeUInt32BE(count, 16);
      } else if (parents.has(type)) {
        box = Buffer.concat([box.subarray(0, 8), ...rewrite(at + 8, at + size)]);
      }
      box.writeUInt32BE(box.length, 0);
      boxes.push(box);
      at += size;
    }
    return boxes;
  };
  return new Uint8Array(Buffer.concat(rewrite(0, fixture.length)));
}

// POST /api/v1/transcribe: docs/specs/incidents/voice-transcription.md
describe("voice note transcription route", () => {
  let POST: any;

  const note = (type = "audio/webm", bytes?: number) => {
    const ext = type === "audio/mp4" ? "mp4" : "webm";
    const data = bytes === undefined
      ? readFileSync(new URL("../fixtures/silence." + ext, import.meta.url))
      : new Uint8Array(bytes);
    return new File([data], "browser.blob", { type });
  };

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
    gateway.mockClear();
    authMock.mockReset();
    signedInAs("alice");
  });

  it("forwards MP4 with a fixed safe name", async () => {
    expect((await call(note("audio/mp4"))).status).toBe(200);
    expect(gateway.mock.calls[0]?.[0].name).toBe("note.mp4");
  });

  it("rejects incorrect, missing and duplicate media without forwarding", async () => {
    const mismatch = new File([note()], "note.mp4", { type: "audio/mp4" });
    for (const file of [mismatch, note("audio/webm", 32), note("audio/mp4", 0)]) {
      expect((await call(file)).status).toBe(400);
    }
    const form = new FormData();
    form.append("audio", note());
    form.append("audio", note());
    const request = new Request("http://localhost/", {
      method: "POST", headers: { origin: "http://localhost:3000" }, body: form,
    });
    expect((await POST(request)).status).toBe(400);
    expect(gateway).not.toHaveBeenCalled();
  });

  it("checks origin before multipart parsing", async () => {
    const form = new FormData();
    form.append("audio", note());
    const request = new Request("http://localhost/", { method: "POST", body: form });
    expect((await POST(request)).status).toBe(403);
    expect(request.bodyUsed).toBe(false);
    expect(gateway).not.toHaveBeenCalled();
  });

  it("enforces actual bytes despite a low declared length", async () => {
    const form = new FormData();
    form.append("audio", note("audio/webm", 11 * 1024 * 1024));
    const request = new Request("http://localhost/", {
      method: "POST", headers: { origin: "http://localhost:3000", "content-length": "1" }, body: form,
    });
    expect((await POST(request)).status).toBe(400);
    expect(gateway).not.toHaveBeenCalled();
  });

  it("ignores a declared length above the cap and reads what arrives", async () => {
    // Answering from the header alone would leave the body unread, which is
    // what throws inside the server; the answer comes from the bytes.
    const form = new FormData();
    form.append("audio", note());
    const request = new Request("http://localhost/", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-length": String(11 * 1024 * 1024) },
      body: form,
    });
    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(request.bodyUsed).toBe(true);
  });

  it("reads an MP4's header and never its sample table", async () => {
    // Two million declared samples in 1 MiB; at 10 MiB, building this table
    // took half a gigabyte of heap. Every sample is empty, so reading even the
    // first packet would refuse the file; reading only the header passes it on.
    const bomb = new File([sampleTableBomb(2 * 1024 * 1024)], "bomb.mp4", { type: "audio/mp4" });

    expect((await call(bomb)).status).toBe(200);
    expect(gateway).toHaveBeenCalledTimes(1);
  });

  it("forwards WebM with a fixed safe name", async () => {
    const response = await call(note());
    expect(response.status).toBe(200);
    expect(gateway.mock.calls[0]?.[0].name).toBe("note.webm");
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