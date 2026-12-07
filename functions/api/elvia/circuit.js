import { getCircuitParticipant, saveCircuitParticipant } from "../../_shared/elvia-processing.js";

function safeCode(error) {
  const message = error instanceof Error ? error.message : "";
  if (message.startsWith("Missing Cloudflare environment variable:")) return "configuration_missing";
  const authStatus = message.match(/^Google service account auth failed: (\d{3})$/)?.[1];
  if (authStatus) return `google_auth_${authStatus}`;
  const sheetsStatus = message.match(/^Google Sheets .* failed: (\d{3})$/)?.[1];
  if (sheetsStatus) return `google_sheets_${sheetsStatus}`;
  return "circuit_storage_error";
}

export async function onRequestGet({ request, env }) {
  try {
    const participantId = new URL(request.url).searchParams.get("participantId") || "";
    return await getCircuitParticipant(env, participantId);
  } catch (error) {
    console.error("Circuit participant load failed", error);
    return Response.json({ error: "No se pudo cargar el progreso", code: safeCode(error) }, { status: 500 });
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    return await saveCircuitParticipant(env, body);
  } catch (error) {
    console.error("Circuit participant save failed", error);
    return Response.json({ error: "No se pudo guardar el progreso", code: safeCode(error) }, { status: 500 });
  }
}