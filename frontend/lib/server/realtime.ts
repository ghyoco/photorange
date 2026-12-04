import { createHmac } from "node:crypto";
import { roomTopic, type RoomEventAccess } from "@/lib/room-events";

export function realtimeConfig() {
  const url = process.env.SUPABASE_URL;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  const signingKey = process.env.SUPABASE_REALTIME_JWT_SECRET;
  if (!url || !publishableKey?.startsWith("sb_publishable_") || !signingKey)
    return null;
  return { url, publishableKey, signingKey };
}

const encode = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

export function roomEventAccess(
  config: NonNullable<ReturnType<typeof realtimeConfig>>,
  id: string,
  roomExpiry: string,
): RoomEventAccess {
  const iat = Math.floor(Date.now() / 1000);
  const exp = Math.min(iat + 600, Math.floor(Date.parse(roomExpiry) / 1000));
  const topic = roomTopic(id);
  const header = encode({ alg: "HS256", typ: "JWT" });
  const body = encode({
    sub: id,
    role: "authenticated",
    aud: "authenticated",
    photorange_topic: topic,
    iat,
    exp,
  });
  const signature = createHmac("sha256", config.signingKey)
    .update(`${header}.${body}`)
    .digest("base64url");
  return {
    url: config.url,
    publishableKey: config.publishableKey,
    topic,
    jwt: `${header}.${body}.${signature}`,
    expiresAt: exp * 1000,
  };
}
