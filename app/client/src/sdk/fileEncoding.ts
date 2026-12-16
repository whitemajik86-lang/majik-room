// Base64 encoding for browser file uploads.
//
// The obvious one-liner — `btoa(String.fromCharCode(...new Uint8Array(buf)))`
// — passes every byte as a separate JS argument and throws "RangeError:
// Maximum call stack size exceeded" on multi-megabyte payloads, which is the
// size class of every phone photo. Encode with these helpers instead of
// hand-rolling the conversion. Straight port of the SDK's file-encoding
// module.

/**
 * Base64-encode raw bytes. Uses the engine's native
 * `Uint8Array.prototype.toBase64` when present; older engines fall back to
 * building the intermediate binary string in bounded 32 KB chunks (small
 * enough to never hit the call-argument limit, large enough that a phone
 * photo costs a few hundred calls instead of millions) and encoding once
 * with `btoa`. Safe for payloads of any size a space realistically accepts.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  const native = bytes as Uint8Array & { toBase64?: () => string };
  if (typeof native.toBase64 === "function") {
    return native.toBase64();
  }
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk as unknown as number[]);
  }
  return btoa(binary);
}

/**
 * Read a browser `File`/`Blob` (file input, drag-drop, camera capture) into
 * the `{ dataBase64, mimeType }` shape the upload actions accept. Pass the
 * result through the action request; the server hands it to blob storage
 * without re-encoding.
 */
// iOS Safari often hands over files (MP3s from iCloud/Files especially)
// with an empty or generic type. Infer the real type from the extension
// so the server's audio/image check sees "audio/mpeg", not
// "application/octet-stream", for a perfectly good song.
const MIME_BY_EXTENSION: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  m4b: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  wave: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/opus",
  flac: "audio/flac",
  aif: "audio/aiff",
  aiff: "audio/aiff",
  caf: "audio/x-caf",
  amr: "audio/amr",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  avif: "image/avif",
  bmp: "image/bmp",
};

function mimeForFile(file: File | Blob): string {
  const declared = file.type.trim().toLowerCase();
  const name = "name" in file ? file.name : "";
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const inferred = MIME_BY_EXTENSION[ext];
  // Trust a real declared type, except known nonstandard audio aliases
  // some phones send, which we canonicalize for playback/storage.
  if (declared && declared !== "application/octet-stream") {
    if (declared === "audio/x-m4a" || declared === "audio/m4a") return "audio/mp4";
    if (declared === "audio/mp3" || declared === "audio/x-mpeg") return "audio/mpeg";
    if (declared === "audio/x-wav" || declared === "audio/wave") return "audio/wav";
    return declared;
  }
  return inferred ?? "application/octet-stream";
}

export async function fileToBase64(file: File | Blob): Promise<{ dataBase64: string; mimeType: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return {
    dataBase64: bytesToBase64(bytes),
    mimeType: mimeForFile(file),
  };
}
