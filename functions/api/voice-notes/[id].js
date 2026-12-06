import { errorResponse, getDriveAccessToken, json } from "../../_shared/google-drive.js";

export async function onRequestGet({ request, env, params }) {
  try {
    const id = params.id;
    if (!id) return json({ error: "Note id is required" }, 400);
    const token = await getDriveAccessToken(env);
    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!response.ok) return json({ error: "Voice note not found" }, response.status === 404 ? 404 : 502);
    const audio = await response.arrayBuffer();
    return new Response(audio, {
      status: 200,
      headers: {
        "content-type": response.headers.get("content-type") || "audio/webm",
        "content-length": String(audio.byteLength),
        "cache-control": "private, max-age=300"
      }
    });
  } catch (error) {
    return errorResponse(error);
  }
}