import { getDriveAccessToken, getDriveFolderId, errorResponse, json } from "./_drive-auth.mts";

const allowedAudioTypes = new Set(["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav"]);
const allowedImageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const maxImageSize = 4 * 1024 * 1024;
const maxTextLength = 5000;

type EntryKind = "audio" | "image" | "text";

async function readMultipart(request: Request): Promise<{ file: File; kind: EntryKind; title: string; text: string }> {
  const form = await request.formData();
  const kind = String(form.get("kind") || "audio") as EntryKind;
  const text = String(form.get("text") || "").trim().slice(0, maxTextLength);
  const title = String(form.get("title") || "").trim().slice(0, 120);

  if (kind === "text") {
    if (!text) throw new Error("Text is required");
    return { file: new File([text], "note.txt", { type: "text/plain" }), kind, title: title || text.slice(0, 80), text };
  }

  if (kind !== "audio" && kind !== "image") throw new Error("Unsupported entry type");
  const file = form.get(kind === "image" ? "image" : "audio");
  if (!(file instanceof File) || file.size === 0) throw new Error(`${kind} file is required`);
  if (kind === "audio" && !allowedAudioTypes.has(file.type)) throw new Error("Unsupported audio format");
  if (kind === "image" && !allowedImageTypes.has(file.type)) throw new Error("Unsupported image format");
  if (kind === "image" && file.size > maxImageSize) throw new Error("Image exceeds the 4 MB limit");
  return { file, kind, title: title || (kind === "image" ? "Foto" : "Nota de voz"), text };
}

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const { file, kind, title, text } = await readMultipart(request);
    const token = await getDriveAccessToken();
    const createdAt = new Date().toISOString();
    const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1] || "bin";
    const metadata = { name: `${title} - ${createdAt}.${extension}`, parents: [getDriveFolderId()], description: JSON.stringify({ kind, title, text, createdAt }) };
    const form = new FormData();
    form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
    form.append("file", file, file.name || `${kind}.${extension}`);
    const upload = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,createdTime,size", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
    if (!upload.ok) throw new Error(`Drive upload failed: ${upload.status}`);
    return json(await upload.json(), 201);
  } catch (error) {
    return errorResponse(error);
  }
}
