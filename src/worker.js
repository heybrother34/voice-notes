import { onRequestGet as listVoiceNotes, onRequestPost as saveVoiceNote } from "../functions/api/voice-notes/index.js";
import { onRequestGet as getVoiceNote } from "../functions/api/voice-notes/[id].js";
import { onRequestPost as processElviaAudio } from "../functions/api/elvia/process-audio.js";
import { onRequestGet as checkElviaGoogleAccess } from "../functions/api/elvia/google-check.js";
import { onRequestGet as getCircuitParticipant, onRequestPost as saveCircuitParticipant } from "../functions/api/elvia/circuit.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/voice-notes") {
      if (request.method === "GET") return listVoiceNotes({ request, env });
      if (request.method === "POST") return saveVoiceNote({ request, env });
      return new Response("Method not allowed", { status: 405, headers: { allow: "GET, POST" } });
    }

    if (url.pathname === "/api/elvia/google-check") {
      if (request.method === "GET") return checkElviaGoogleAccess({ request, env });
      return new Response("Method not allowed", { status: 405, headers: { allow: "GET" } });
    }

    if (url.pathname === "/api/elvia/circuit") {
      if (request.method === "GET") return getCircuitParticipant({ request, env });
      if (request.method === "POST") return saveCircuitParticipant({ request, env });
      return new Response("Method not allowed", { status: 405, headers: { allow: "GET, POST" } });
    }

    if (url.pathname === "/api/elvia/process-audio") {
      if (request.method === "POST") return processElviaAudio({ request, env });
      return new Response("Method not allowed", { status: 405, headers: { allow: "POST" } });
    }

    const noteMatch = url.pathname.match(/^\/api\/voice-notes\/([^/]+)$/);
    if (noteMatch && request.method === "GET") {
      return getVoiceNote({ request, env, params: { id: decodeURIComponent(noteMatch[1]) } });
    }

    return env.ASSETS.fetch(request);
  }
};