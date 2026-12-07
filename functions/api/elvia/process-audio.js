import { processElviaWebAudio } from "../../_shared/elvia-processing.js";

export async function onRequestPost({ request, env }) {
  try {
    return await processElviaWebAudio(request, env);
  } catch (error) {
    console.error("Elvia web audio processing failed", error);
    const message = error instanceof Error ? error.message : "";
    let code = "processing_error";
    if (message.startsWith("Missing Cloudflare environment variable:")) {
      code = "configuration_missing";
    } else if (message.startsWith("Unexpected token") || message.includes("private_key")) {
      code = "google_service_account_invalid";
    } else {
      const failures = [
        [/^OpenAI audio\/transcriptions failed: (\d{3})$/, "openai_transcription"],
        [/^OpenAI chat completion failed: (\d{3})$/, "openai_chat"],
        [/^Google service account auth failed: (\d{3})$/, "google_auth"],
        [/^Google Sheets (?:read|header read|append) failed: (\d{3})$/, "google_sheets"],
        [/^Google Docs append failed: (\d{3})$/, "google_docs"]
      ];
      for (const [pattern, stage] of failures) {
        const status = message.match(pattern)?.[1];
        if (status) {
          code = `${stage}_${status}`;
          break;
        }
      }
    }
    return Response.json({ error: "No se pudo procesar la nota", code }, { status: 500 });
  }
}