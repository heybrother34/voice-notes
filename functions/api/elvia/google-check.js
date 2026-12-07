import { checkElviaGoogleAccess } from "../../_shared/elvia-processing.js";

export async function onRequestGet({ env }) {
  try {
    return await checkElviaGoogleAccess(env);
  } catch (error) {
    console.error("Elvia Google access check failed", error);
    return Response.json({ ok: false, code: "configuration_or_auth_error" }, { status: 500 });
  }
}
