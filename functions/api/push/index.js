import { buildPushPayload } from "@block65/webcrypto-web-push";

const json = (body, status = 200) => Response.json(body, { status });
const subscriptionPrefix = "subscription:";
const maxSubscriptions = 100;

function pushConfig(env) {
  if (!env.VOICE_NOTES_PUSH_SUBSCRIPTIONS) throw new Error("Push storage is not configured");
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) throw new Error("VAPID keys are not configured");
  return {
    store: env.VOICE_NOTES_PUSH_SUBSCRIPTIONS,
    vapid: {
      subject: env.VAPID_SUBJECT || "mailto:ulloaa292@gmail.com",
      publicKey: env.VAPID_PUBLIC_KEY,
      privateKey: env.VAPID_PRIVATE_KEY
    }
  };
}

async function subscriptionKey(endpoint) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return `${subscriptionPrefix}${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

async function listSubscriptions(store) {
  const subscriptions = [];
  let cursor;
  do {
    const page = await store.list({ prefix: subscriptionPrefix, limit: 100, cursor });
    for (const key of page.keys) {
      const value = await store.get(key.name, { type: "json" });
      if (value?.endpoint && value?.keys?.p256dh && value?.keys?.auth) subscriptions.push({ key: key.name, value });
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return subscriptions;
}

export async function onRequestGet({ env, params }) {
  if (params?.path !== "vapid-public-key") return json({ error: "Not found" }, 404);
  if (!env.VAPID_PUBLIC_KEY) return json({ error: "VAPID public key is not configured" }, 503);
  return json({ publicKey: env.VAPID_PUBLIC_KEY });
}

export async function onRequestPost({ request, env, params }) {
  const action = params?.path;
  if (!["subscribe", "unsubscribe", "send"].includes(action)) return json({ error: "Not found" }, 404);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }

  if (action === "subscribe") {
    try {
      const { store } = pushConfig(env);
      const subscription = body;
      if (typeof subscription?.endpoint !== "string" || !subscription.endpoint.startsWith("https://") || typeof subscription?.keys?.p256dh !== "string" || typeof subscription?.keys?.auth !== "string") {
        return json({ error: "Invalid push subscription" }, 400);
      }
      const key = await subscriptionKey(subscription.endpoint);
      const current = await store.get(key);
      if (!current) {
        const page = await store.list({ prefix: subscriptionPrefix, limit: maxSubscriptions });
        if (page.keys.length >= maxSubscriptions) return json({ error: "Subscription limit reached" }, 429);
      }
      await store.put(key, JSON.stringify(subscription));
      return json({ success: true }, 201);
    } catch (error) {
      console.error("Push subscribe failed", error);
      return json({ error: "Could not save push subscription" }, 500);
    }
  }

  if (action === "unsubscribe") {
    try {
      const { store } = pushConfig(env);
      if (typeof body?.endpoint !== "string") return json({ error: "Endpoint is required" }, 400);
      await store.delete(await subscriptionKey(body.endpoint));
      return json({ success: true });
    } catch (error) {
      console.error("Push unsubscribe failed", error);
      return json({ error: "Could not remove push subscription" }, 500);
    }
  }

  if (!env.PUSH_SEND_SECRET || request.headers.get("x-push-secret") !== env.PUSH_SEND_SECRET) {
    return json({ error: "Unauthorized" }, 401);
  }

  try {
    const { store, vapid } = pushConfig(env);
    const message = {
      title: String(body?.title || "Hola, Elvia").slice(0, 100),
      body: String(body?.body || "").slice(0, 300),
      url: typeof body?.url === "string" && body.url.startsWith("/") ? body.url : "/",
      tag: String(body?.tag || "elvia-daily").slice(0, 80)
    };
    const subscriptions = await listSubscriptions(store);
    let sent = 0;
    let failed = 0;
    await Promise.all(subscriptions.map(async ({ key, value }) => {
      try {
        const payload = await buildPushPayload({ data: JSON.stringify(message), options: { ttl: 300, urgency: "normal" } }, value, vapid);
        const response = await fetch(value.endpoint, { method: "POST", ...payload });
        if (response.status === 404 || response.status === 410) {
          await store.delete(key);
          failed += 1;
        } else if (!response.ok) {
          failed += 1;
        } else {
          sent += 1;
        }
      } catch (error) {
        console.error("Push delivery failed", error);
        failed += 1;
      }
    }));
    return json({ success: true, sent, failed });
  } catch (error) {
    console.error("Push send failed", error);
    return json({ error: "Could not send push notifications" }, 500);
  }
}