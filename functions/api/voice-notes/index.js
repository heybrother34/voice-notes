import { errorResponse, getDriveAccessToken, getDriveFolderId, json } from "../../_shared/google-drive.js";

const allowedAudioTypes = new Set(["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav"]);
const allowedImageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const maxImageSize = 4 * 1024 * 1024;
const maxTextLength = 5000;

export async function onRequestGet({ env }) {
  try {
    const token = await getDriveAccessToken(env);
    const params = new URLSearchParams({
      q: `'${getDriveFolderId(env)}' in parents and trashed = false`,
      fields: "files(id,name,mimeType,createdTime,size,description)",
      orderBy: "createdTime desc",
      pageSize: "100"
    });
    const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!response.ok) throw new Error(`Drive list failed: ${response.status}`);

    const data = await response.json();
    const entries = (data.files || []).flatMap((file) => {
      let metadata = {};
      try { metadata = JSON.parse(file.description || "{}"); } catch { /* Older files may not have metadata. */ }
      const kind = metadata.kind || (file.mimeType.startsWith("audio/") ? "audio" : "");
      if (!["audio", "image", "text"].includes(kind)) return [];
      return [{
        id: file.id,
        kind,
        title: metadata.title || file.name.replace(/\s-\s[^-]+\.[^.]+$/, ""),
        text: metadata.text || "",
        createdTime: metadata.createdAt || file.createdTime,
        mimeType: file.mimeType,
        url: `/api/voice-notes/${file.id}`
      }];
    });
    return json(entries);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const form = await request.formData();
    const kind = String(form.get("kind") || "audio");
    const text = String(form.get("text") || "").trim().slice(0, maxTextLength);
    const title = String(form.get("title") || "").trim().slice(0, 120);
    let file;

    if (kind === "text") {
      if (!text) return json({ error: "Text is required" }, 400);
      file = new File([text], "note.txt", { type: "text/plain" });
    } else {
      if (kind !== "audio" && kind !== "image") return json({ error: "Unsupported entry type" }, 400);
      file = form.get(kind === "image" ? "image" : "audio");
      if (!(file instanceof File) || file.size === 0) return json({ error: `${kind} file is required` }, 400);
      if (kind === "audio" && !allowedAudioTypes.has(file.type)) return json({ error: "Unsupported audio format" }, 400);
      if (kind === "image" && !allowedImageTypes.has(file.type)) return json({ error: "Unsupported image format" }, 400);
      if (kind === "image" && file.size > maxImageSize) return json({ error: "Image exceeds the 4 MB limit" }, 400);
    }

    const finalTitle = title || (kind === "image" ? "Foto" : kind === "text" ? text.slice(0, 80) : "Nota de voz");
    const token = await getDriveAccessToken(env);
    const createdAt = new Date().toISOString();
    const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1] || "bin";
    const metadata = {
      name: `${finalTitle} - ${createdAt}.${extension}`,
      parents: [getDriveFolderId(env)],
      description: JSON.stringify({ kind, title: finalTitle, text, createdAt })
    };
    const uploadForm = new FormData();
    uploadForm.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
    uploadForm.append("file", file, file.name || `${kind}.${extension}`);
    const upload = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,createdTime,size", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: uploadForm
    });
    if (!upload.ok) throw new Error(`Drive upload failed: ${upload.status}`);
    return json(await upload.json(), 201);
  } catch (error) {
    return errorResponse(error);
  }
}