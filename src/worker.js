import { onRequestGet as listVoiceNotes, onRequestPost as saveVoiceNote } from "../functions/api/voice-notes/index.js";
import { onRequestGet as getVoiceNote } from "../functions/api/voice-notes/[id].js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/voice-notes") {
      if (request.method === "GET") return listVoiceNotes({ request, env });
      if (request.method === "POST") return saveVoiceNote({ request, env });
      return new Response("Method not allowed", { status: 405, headers: { allow: "GET, POST" } });
    }

    const noteMatch = url.pathname.match(/^\/api\/voice-notes\/([^/]+)$/);
    if (noteMatch && request.method === "GET") {
      return getVoiceNote({ request, env, params: { id: decodeURIComponent(noteMatch[1]) } });
    }

    return env.ASSETS.fetch(request);
  }
};