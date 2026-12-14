import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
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

// Return only fixed validation messages. No temporary files or parser errors in logs.
export async function readAudio(request: Request): Promise<File | string> {
  const type = request.headers.get("content-type") ?? "";
  if (!request.body || !/^multipart\/form-data\s*;/i.test(type)) return malformed;
  if (Number(request.headers.get("content-length")) > MAX_REQUEST) return oversized;

  let received = 0;
  let size = 0;
  let mime = "";
  let invalid = false;
  const chunks: Buffer[] = [];
  try {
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

    const source = Readable.fromWeb(request.body as Parameters<typeof Readable.fromWeb>[0]);
    await pipeline(source, async function* (body) {
      for await (const chunk of body) {
        received += chunk.length;
        if (received > MAX_REQUEST) throw new Error("Upload limit exceeded");
        yield chunk;
      }
    }, parser);

    if (invalid) return malformed;
    if (!mime) return "audio is required.";
    if (received - size > OVERHEAD || size > MAX_AUDIO_BYTES) return oversized;
    const check = checkAudioUpload({ type: mime, size });
    if (!check.ok) return check.message;
    const bytes = Buffer.concat(chunks, size);
    if (!size || !(await validAudio(bytes, mime))) return malformed;
    return new File([bytes], audioFileName(mime), { type: mime });
  } catch {
    return received > MAX_REQUEST ? oversized : malformed;
  }
}
