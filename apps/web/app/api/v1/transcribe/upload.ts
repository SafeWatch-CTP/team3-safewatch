/*
 * Reads the single multipart audio part of a transcription request into a File.
 * The body is bounded before parsing, and the audio is never written anywhere:
 * it is validated, handed to the gateway, and dropped.
 * Spec: docs/specs/incidents/voice-transcription.md
 */
import { finished } from "node:stream/promises";
import busboy from "busboy";
import { BufferSource, EncodedPacketSink, Input, MP4, WEBM } from "mediabunny";
import { MAX_AUDIO_BYTES, audioFileName, checkAudioUpload } from "@project/domain";

const OVERHEAD = 64 * 1024;
const MAX_REQUEST = MAX_AUDIO_BYTES + OVERHEAD;
const malformed = "Expected one multipart audio file.";
const oversized = "audio must be at most 10 MB with at most 64 KiB of multipart overhead.";

async function validAudio(bytes: Buffer, mime: string) {
  const expected = mime === "audio/mp4" ? MP4 : WEBM;
  const input = new Input({ source: new BufferSource(bytes), formats: [expected] });
  try {
    if (await input.getFormat() !== expected) return false;
    const tracks = await input.getTracks();
    const track = tracks[0];
    if (tracks.length !== 1 || !track?.isAudioTrack() || !(await track.getCodec())) return false;
    const packet = await new EncodedPacketSink(track).getFirstPacket();
    return Boolean(packet?.byteLength);
  } finally {
    input.dispose();
  }
}

/**
 * Reads the body to its end, keeping at most MAX_REQUEST bytes. Returns null
 * once the request is over the limit. Neither a bridged web stream nor a
 * cancelled one is safe here: both tear the stream down while the server is
 * still writing to it, and the throw lands outside the request.
 */
async function readBody(body: ReadableStream<Uint8Array>) {
  const parts: Buffer[] = [];
  let received = 0;
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received <= MAX_REQUEST) parts.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally {
    reader.releaseLock();
  }
  return received > MAX_REQUEST ? null : Buffer.concat(parts);
}

// Return only fixed validation messages. No temporary files or parser errors in logs.
export async function readAudio(request: Request): Promise<File | string> {
  const type = request.headers.get("content-type") ?? "";
  if (!request.body || !/^multipart\/form-data\s*;/i.test(type)) return malformed;
  if (Number(request.headers.get("content-length")) > MAX_REQUEST) return oversized;

  let size = 0;
  let mime = "";
  let invalid = false;
  const chunks: Buffer[] = [];

  try {
    const body = await readBody(request.body);
    if (!body) return oversized;

    const parser = busboy({
      headers: { "content-type": type },
      // Busboy emits partsLimit when it reaches the threshold.
      limits: { files: 1, fields: 0, parts: 2, fileSize: MAX_AUDIO_BYTES + 1 },
    });
    const reject = () => { invalid = true; };
    parser.on("filesLimit", reject).on("fieldsLimit", reject).on("partsLimit", reject);
    parser.on("file", (name, stream, info) => {
      if (name !== "audio" || mime) invalid = true;
      mime = info.mimeType;
      stream.on("error", reject);
      stream.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size <= MAX_AUDIO_BYTES) chunks.push(chunk);
      });
    });
    parser.end(body);
    await finished(parser);

    if (invalid) return malformed;
    if (!mime) return "audio is required.";
    if (body.byteLength - size > OVERHEAD || size > MAX_AUDIO_BYTES) return oversized;
    const check = checkAudioUpload({ type: mime, size });
    if (!check.ok) return check.message;
    const bytes = Buffer.concat(chunks, size);
    if (!size || !(await validAudio(bytes, mime))) return malformed;
    return new File([bytes], audioFileName(mime), { type: mime });
  } catch {
    return malformed;
  }
}
