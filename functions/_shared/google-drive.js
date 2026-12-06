const driveScope = "https://www.googleapis.com/auth/drive";

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers }
  });
}

function required(env, name) {
  const value = env[name];
  if (!value) throw new Error(`Missing Cloudflare environment variable: ${name}`);
  return value;
}

export async function getDriveAccessToken(env) {
  const body = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID || required(env, "GOOGLE_DRIVE_CLIENT_ID"),
    client_secret: env.GOOGLE_CLIENT_SECRET || required(env, "GOOGLE_DRIVE_CLIENT_SECRET"),
    refresh_token: required(env, "GOOGLE_REFRESH_TOKEN"),
    grant_type: "refresh_token",
    scope: driveScope
  });

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body
  });
  if (!response.ok) throw new Error(`Google OAuth failed: ${response.status}`);

  const data = await response.json();
  if (!data.access_token) throw new Error("Google OAuth returned no access token");
  return data.access_token;
}

export function getDriveFolderId(env) {
  return required(env, "GOOGLE_DRIVE_FOLDER_ID");
}

export function errorResponse(error) {
  console.error(error);
  const message = error instanceof Error ? error.message : "";
  const oauthStatus = message.match(/^Google OAuth failed: (\d{3})$/)?.[1];
  const driveStatus = message.match(/^Drive (?:list|upload) failed: (\d{3})$/)?.[1];
  const code = message.startsWith("Missing Cloudflare environment variable:")
    ? "configuration_missing"
    : oauthStatus
      ? `google_oauth_${oauthStatus}`
      : driveStatus
        ? `google_drive_${driveStatus}`
        : "storage_failure";
  return json({ error: "Unable to process voice note", code }, 500);
}