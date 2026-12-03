import { createRoom, respond } from "@/lib/server/rooms";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  return respond(() => createRoom(request));
}
