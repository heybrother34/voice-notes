import { processElviaWebAudio } from "../../_shared/elvia-processing.js";

export async function onRequestPost({ request, env }) {
  try {
    return await processElviaWebAudio(request, env);
  } catch (error) {
    console.error("Elvia web audio processing failed", error);
    const message = error instanceof Error ? error.message : "";
    const code = message.startsWith("Missing Cloudflare environment variable:")
      ? "configuration_missing"
      : message.match(/^(OpenAI|Google service account|Google Sheets|Google Docs) .* failed: (\d{3})$/)?.[1]?.toLowerCase().replaceAll(" ", "_") || "processing_error";
    return Response.json({ error: "No se pudo procesar la nota", code }, { status: 500 });
  }
}