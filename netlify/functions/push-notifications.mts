import { Netlify } from "@netlify/functions";
import webPush from "web-push";
import { getStore } from "@netlify/blobs";

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8" }
});

async function readSubscriptions(): Promise<any[]> {
  const store = getStore("elvia-push-subscriptions");
  const value = await store.get("subscriptions", { type: "json" });
  return Array.isArray(value) ? value : [];
}

async function writeSubscriptions(subscriptions: any[]): Promise<void> {
  const store = getStore("elvia-push-subscriptions");
  await store.setJSON("subscriptions", subscriptions);
}

export default async function handler(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;

  if (request.method === "GET" && path.endsWith("/vapid-public-key")) {
    const publicKey = Netlify.env.get("VAPID_PUBLIC_KEY");
    return publicKey
      ? json({ publicKey })
      : json({ error: "VAPID public key is not configured" }, 503);
  }

  if (request.method === "POST" && path.endsWith("/subscribe")) {
    try {
      const subscription = await request.json() as any;
      if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
        return json({ error: "Invalid push subscription" }, 400);
      }
      const subscriptions = await readSubscriptions();
      const unique = subscriptions.filter((item) => item.endpoint !== subscription.endpoint);
      unique.push(subscription);
      await writeSubscriptions(unique);
      return json({ success: true, count: unique.length }, 201);
    } catch {
      return json({ error: "Could not save subscription" }, 500);
    }
  }

  if (request.method === "POST" && path.endsWith("/unsubscribe")) {
    try {
      const body = await request.json() as any;
      const subscriptions = await readSubscriptions();
      await writeSubscriptions(subscriptions.filter((item) => item.endpoint !== body.endpoint));
      return json({ success: true });
    } catch {
      return json({ error: "Could not remove subscription" }, 500);
    }
  }

  if (request.method === "POST" && path.endsWith("/send")) {
    const secret = request.headers.get("x-push-secret");
    if (!Netlify.env.get("PUSH_SEND_SECRET") || secret !== Netlify.env.get("PUSH_SEND_SECRET")) {
      return json({ error: "Unauthorized" }, 401);
    }

    const publicKey = Netlify.env.get("VAPID_PUBLIC_KEY");
    const privateKey = Netlify.env.get("VAPID_PRIVATE_KEY");
    const subject = Netlify.env.get("VAPID_SUBJECT") || "mailto:admin@example.com";
    if (!publicKey || !privateKey) return json({ error: "VAPID keys are not configured" }, 503);

    webPush.setVapidDetails(subject, publicKey, privateKey);
    const body = await request.json() as { title?: string; body?: string; url?: string; tag?: string };
    const payload = JSON.stringify({
      title: body.title || "Nota para Elvia",
      body: body.body || "",
      url: body.url || "/",
      tag: body.tag || "elvia-daily"
    });

    const subscriptions = await readSubscriptions();
    let sent = 0;
    let failures = 0;
    const retained: any[] = [];

    await Promise.all(subscriptions.map(async (subscription) => {
      try {
        await webPush.sendNotification(subscription, payload);
        sent += 1;
        retained.push(subscription);
      } catch (error: any) {
        if (error?.statusCode !== 410 && error?.statusCode !== 404) retained.push(subscription);
        failures += 1;
      }
    }));

    await writeSubscriptions(retained);
    return json({ success: true, sent, failures });
  }

  return json({ error: "Not found" }, 404);
}
